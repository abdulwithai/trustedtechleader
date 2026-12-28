ui.page(class extends ui.Page {
  constructor(root) {
    super(root);
    this.tabs = { biz: 4, trk: 2 };
  }

  more(s) {
    const B = [["Who can replace a roof before winter near me?", "works in your area, explains its prices and is booking fall jobs now."], ["Which dentist near me is good with nervous kids?", "sees children on Saturdays, and parents mention the patience in their reviews."], ["Who can help me set up a small LLC?", "sets up LLCs, lists what’s included and answers new clients the same day."], ["Where can I order a gluten-free birthday cake?", "bakes gluten-free cakes to order and needs three days’ notice."]];
    return {
      bizQ: B[s.biz][0], bizA: B[s.biz][1]
    };
  }
});
