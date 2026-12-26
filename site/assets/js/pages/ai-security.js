ui.page(class extends ui.Page {
  constructor(root) {
    super(root);
    this.tabs = { rp: 4, rt: 3, ru: 2 };
    Object.assign(this.state, { kind: -1, ans: [], rc: [1,0,0,1,0,0], ap: 0 });
  }

  more(s) {
    const Q = [[["Does it ask for a login before it shows any customer details?", "Put customer pages behind a login", "Open your app’s link in a private browser window. If you can see customer details without signing in, take that page offline until it’s fixed.", "2 minutes to check"], ["Have you checked that one customer can’t open another’s records?", "Test it as two customers", "Sign in as one test customer and copy the link to a record. Open it as another. The app should refuse.", "10 minutes"], ["Do you know where its passwords and access keys are kept?", "Find out where the keys are", "Ask whoever built it: “Can a visitor’s browser see any of our keys?” If it’s a yes or a maybe, have them cancelled and replaced.", "One message"], ["Could you get your data back if it was deleted tonight?", "Make a backup, then test it", "Export your data today. Keep a copy somewhere the app can’t reach.", "15 minutes"]], [["Could you list everything your agent can open, send or pay?", "Write down what it can reach", "Open its settings and list every connected account. Disconnect any it doesn’t need for its job.", "15 minutes"], ["Does a person say yes before it pays, deletes or emails someone new?", "Add a person’s yes", "Turn on approval for payments, deleting and new contacts. No such setting? Take that access away for now.", "10 minutes"], ["Does it have its own login, separate from yours?", "Give it its own login", "Make an account just for the agent, with only the access it needs. Never the admin one.", "20 minutes"], ["Does someone know how to switch it off?", "Find the off switch", "Find the pause or disconnect button and try it once. Show one other person.", "5 minutes"]], [["Do you know which AI tools your team uses?", "Ask what people use", "Send the team one message: “Which AI tools do you use for work?” No blame. You just want the list.", "5 minutes"], ["Does everyone know what must never be pasted in?", "Write a never-paste list", "Start with passwords, customer details, and health or payment information. Put it in one short message.", "10 minutes"], ["Are work accounts separate from personal ones?", "Move work to work accounts", "Use a business plan, where the company controls sharing and what the AI may learn from.", "An afternoon"], ["Do you know if anyone has shared a page or app they made with AI?", "Look for public links", "Ask who has shared something they made with AI. Open each link in a private browser window. If you can see it, so can a stranger.", "10 minutes"]]];
    const done = s.ans.length === 4, cur = s.kind >= 0 && !done ? Q[s.kind][s.ans.length] : null;
    const gaps = done ? Q[s.kind].filter((x, i) => !s.ans[i]) : [], g = (i, k) => gaps[i] ? gaps[i][k] : '';
    const focus = (id) => setTimeout(() => document.getElementById(id)?.focus(), 60);
    const answer = (v) => { this.set({ ans: [...s.ans, v] }); focus(s.ans.length === 3 ? 'chk-r' : 'chk-q'); };
    const RC = [["Sends mail in your name", "Drafts it. A person sends it."], ["Pays a fake invoice", "Asks before any payment"], ["Changes what buyers see", "Asks before it publishes"], ["Copies names and phone numbers", "Still reads it. Share less."], ["Reads contracts and pay records", "Still reads them. Share fewer folders."], ["Sees who you meet, and when", "Still sees it. Low risk alone."]];
    const rn = s.rc.filter(Boolean).length, acts = s.rc[0] || s.rc[1] || s.rc[2], R = {};
    RC.forEach((x, i) => { R['r' + i] = { on: s.rc[i] ? 'true' : 'false', cls: s.rc[i] ? (s.ap ? 'on ok' : 'on') : '', t: s.rc[i] ? x[s.ap] : 'Not connected', tap: () => this.set({ rc: s.rc.map((v, k) => k === i ? 1 - v : v) }) }; });
    return {
      c0: s.kind < 0, c1: s.kind >= 0 && !done, c2: done,
      prog: s.kind < 0 ? 'Free' : done ? 'Your result' : 'Question ' + (s.ans.length + 1) + ' of 4',
      b0: s.ans.length >= 0 ? 'on' : '',
      b1: s.ans.length >= 1 ? 'on' : '',
      b2: s.ans.length >= 2 ? 'on' : '',
      b3: s.ans.length >= 3 ? 'on' : '',
      q: cur ? cur[0] : '',
      k0pick: () => { this.set({ kind: 0, ans: [] }); focus('chk-q'); },
      k1pick: () => { this.set({ kind: 1, ans: [] }); focus('chk-q'); },
      k2pick: () => { this.set({ kind: 2, ans: [] }); focus('chk-q'); },
      yes: () => answer(1), no: () => answer(0),
      back: () => s.ans.length ? this.set({ ans: s.ans.slice(0, -1) }) : this.set({ kind: -1 }),
      again: () => this.set({ kind: -1, ans: [] }),
      res: gaps.length ? (gaps.length === 1 ? 'One thing to close' : ['', '', 'Two', 'Three', 'Four'][gaps.length] + ' things to close') : 'Good. Nothing obvious is open.',
      gap: gaps.length > 0, clean: done && !gaps.length, more1: gaps.length > 1, s2: gaps.length > 1, s3: gaps.length > 2, s4: gaps.length > 3,
      fixK: gaps.length > 1 ? 'Start here today' : 'You can do this today', f1: g(0, 1), f1d: g(0, 2), f1t: g(0, 3), f2: g(1, 1), f3: g(2, 1), f4: g(3, 1),
      ...R, apOn: s.ap ? 'true' : 'false', apTap: () => this.set({ ap: 1 - s.ap }),
      rcH: !rn ? 'Nothing connected, so nothing to steal.' : !s.ap ? 'One trick email could reach ' + rn + ' of 6 things.' : acts ? 'Now it has to ask before it sends, pays or publishes.' : 'It can only look. Share less, and it sees less.'
    };
  }
});
