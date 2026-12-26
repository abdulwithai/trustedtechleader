/*
 * The demo agent. Reading the email is the AI's job (POST /api/booking/demo/order, see booking-server/.../chat/demo.mjs).
 * If the AI is off, read() below does it with fixed rules, and the page says so.
 * Everything after that is plain code: finding the product, stock, prices, questions and the reply.
 */
(() => {
  const CATALOG = [
    { id: 'GL-L', name: 'Nitrile gloves, large', unit: 'case', price: 42, stock: 60, words: 'nitrile glove large l' },
    { id: 'GL-M', name: 'Nitrile gloves, medium', unit: 'case', price: 42, stock: 35, words: 'nitrile glove medium m' },
    { id: 'TP-48', name: 'Packing tape, 2 inch', unit: 'roll', price: 3.5, stock: 400, words: 'packing tape clear 2 inch' },
    { id: 'BX-S', name: 'Shipping boxes, small', unit: 'bundle', price: 18, stock: 90, words: 'shipping box small carton' },
    { id: 'BX-L', name: 'Shipping boxes, large', unit: 'bundle', price: 31, stock: 12, words: 'shipping box large carton big' },
    { id: 'WR-1', name: 'Stretch wrap', unit: 'roll', price: 14, stock: 75, words: 'stretch wrap film pallet' },
    { id: 'SG-1', name: 'Safety sign, wet floor', unit: 'sign', price: 11, stock: 25, words: 'safety sign wet floor' },
    { id: 'CL-5', name: 'Floor cleaner, 1 gallon', unit: 'jug', price: 16, stock: 48, words: 'floor cleaner cleaning gallon' },
  ];
  const SAMPLES = [
    'Hi there,\n\nCould we get 10 cases of large nitrile gloves, 4 rolls of packing tape and 2 safety signs?\n\nWe need it by Friday.\n\nThanks,\nSam, Oak Street Cafe',
    'hey its Priya at Bayview Dental\n\nsame as last time but 6 cases of gloves\n20 bundles of large boxes\na dozen rolls stretch wrap\nand some floor cleaner\nplus 3 label printers if you do those\n\nneeded by the 14th pls',
    'Hello,\n\nI was charged twice for my last delivery and nobody is answering the phone. Can somebody please call me back today?\n\nMarcus',
  ];
  const NUM = { a: 1, an: 1, one: 1, two: 2, three: 3, four: 4, five: 5, six: 6, seven: 7, eight: 8, nine: 9, ten: 10, eleven: 11, twelve: 12, fifteen: 15, twenty: 20, thirty: 30, fifty: 50, dozen: 12 };
  const SKIP = new Set('of the and some more please pls we need get could can us our for with case cases roll rolls bundle bundles jug jugs sign signs bottle bottles pack packs unit units x plus also if you do those that is it a an'.split(' '));
  const $ = (s) => document.querySelector(`#demo ${s}`);
  const money = (n) => n.toLocaleString('en-US', { style: 'currency', currency: 'USD' });
  const many = (n, unit) => `${n} ${n === 1 ? unit : unit === 'box' ? 'boxes' : unit + 's'}`;
  const el = (tag, text, cls) => { const e = document.createElement(tag); if (text) e.textContent = text; if (cls) e.className = cls; return e; };
  const stem = (w) => w.replace(/(ses|xes)$/, (m) => m.slice(0, -2)).replace(/([^s])s$/, '$1');
  const tokens = (t) => (t.toLowerCase().match(/[a-z]+|\d+/g) ?? []).map(stem);

  /* Fixed rules for reading, used when the AI is off. */
  function read(text) {
    const lines = [], known = new Set(CATALOG.flatMap((p) => tokens(p.words)).filter((w) => w.length > 2 && !/^\d+$/.test(w)));
    for (const raw of text.split(/\n|,|;|\band\b|\bplus\b|\bbut\b/i)) {
      const part = raw.replace(/[?!.]+$/, '').trim();
      if (!part) continue;
      const dozen = part.match(/\b(\w+)\s+dozen\b/i), n = part.match(/\b(\d{1,5})\b(?!\s*(?:th|st|nd|rd|inch|gallon|am|pm|:))/i);
      const word = part.toLowerCase().split(/\s+/).find((w) => NUM[w] && w !== 'a' && w !== 'an');
      const quantity = dozen ? (NUM[dozen[1].toLowerCase()] ?? (Number(dozen[1]) || 1)) * 12 : n ? Number(n[1]) : word ? NUM[word] : 0;
      const hit = tokens(part).some((w) => known.has(w));
      const counted = quantity && /\b\d|\bdozen\b/.test(part) && !/\b(by|before|at|call|phone|invoice|order)\b/i.test(part);
      if (!hit && !counted) continue;
      const item = part.replace(/^.*?\b(?=\d|(?:a |two |three )?dozen\b)/i, '').replace(/^\d+\s*x?\s*/i, '').replace(/^(?:\w+\s+)?dozen\s+/i, '').replace(/^(?:cases?|rolls?|bundles?|jugs?|bottles?|packs?)\s+(?:of\s+)?/i, '').replace(/^(?:some|more)\s+/i, '').replace(/\s+if you do those$/i, '').trim();
      lines.push({ item: item || part, quantity });
    }
    const by = text.match(/\bby\s+((?:the\s+)?(?:next\s+)?[A-Za-z]*\s?\d*(?:st|nd|rd|th)?)/i);
    const at = text.match(/\b(?:it'?s|this is|i'?m)\s+([A-Z][^\n,.]{2,50})/i), tail = text.trim().split(/\n/).pop().trim();
    return { customer: at ? at[1].trim() : tail.length < 45 && !/\d|\?|by /.test(tail) ? tail : '', neededBy: by ? by[1].trim() : '', lines };
  }

  /* Finds the product. More than one equally good match is a question, not a guess. */
  function match(item) {
    const words = tokens(item).filter((w) => !SKIP.has(w));
    const scored = CATALOG.map((p) => { const have = tokens(p.words); return [words.filter((w) => have.includes(w)).length, p]; }).sort((a, b) => b[0] - a[0]);
    const top = scored[0][0];
    // At least half of what they wrote has to fit.
    return top && top >= words.length / 2 ? scored.filter(([n]) => n === top).map(([, p]) => p) : [];
  }

  let order = null;
  const settled = (l) => l.skip || (l.product && l.qty > 0 && (l.qty <= l.product.stock || l.part));
  const ships = (l) => Math.min(l.qty, l.product.stock);

  function question(l) {
    if (l.skip || settled(l) && !l.asked) return null;
    if (l.choices.length > 1 && !l.product) return ['Which one do they mean?', l.choices.map((p) => [p.name, () => { l.product = p; }])];
    if (!l.product) return ['This isn’t on the price list.', [['Leave it out and say so', () => { l.skip = true; }]]];
    if (!l.qty) return ['They didn’t say how many. The agent won’t guess.', [1, 2, 5].map((n) => [many(n, l.product.unit), () => { l.qty = n; }]).concat([['Leave it out and ask them', () => { l.skip = true; }]])];
    if (l.qty > l.product.stock && !l.part) return [`They want ${l.qty}. Only ${l.product.stock} in stock.`, [[`Send ${l.product.stock} now, the rest later`, () => { l.part = true; }], ['Leave it out and ask them', () => { l.skip = true; }]]];
    return null;
  }

  function draw() {
    const box = $('[data-lines]');
    box.replaceChildren(...order.lines.map((l) => {
      const li = el('li'), p = l.product, sum = p && l.qty && !l.skip ? ships(l) * p.price : 0;
      li.append(el('b', l.skip ? l.item : p ? `${l.qty ? l.qty + ' × ' : ''}${p.name}` : l.item), el('span', l.skip ? 'Left out' : sum ? money(sum) : ''));
      li.append(el('small', `They wrote: “${l.item}”${l.wrote ? `, ${l.wrote}` : ', no amount'}${l.part ? `. ${p.stock} go now, ${l.qty - p.stock} later` : ''}`));
      const q = question(l);
      if (q) {
        const ask = el('div', '', 'd-ask'), row = el('div');
        ask.append(el('b', q[0]), row);
        for (const [label, act] of q[1]) { const b = el('button', label); b.type = 'button'; b.addEventListener('click', () => { act(); hideReply(); draw(); ($('.d-ask button') ?? $('[data-approve]')).focus({ preventScroll: true }); }); row.append(b); }
        li.append(ask);
      }
      return li;
    }));
    const open = order.lines.filter((l) => !settled(l)).length, total = order.lines.reduce((s, l) => s + (l.product && l.qty && !l.skip ? ships(l) * l.product.price : 0), 0);
    $('[data-sum]').textContent = order.lines.length ? `Total to ship now: ${money(total)}` : '';
    $('[data-approve]').hidden = !order.lines.length;
    $('[data-approve]').disabled = open > 0;
    $('[data-left]').textContent = !order.lines.length ? 'It found no order here, so it stops. In a real one, this email would go to a person.' : open ? `${open === 1 ? 'One question' : open + ' questions'} for you first.` : 'Nothing goes out until you say so.';
  }
  const hideReply = () => { $('[data-reply]').hidden = true; };

  function reply() {
    const send = order.lines.filter((l) => !l.skip), out = order.lines.filter((l) => l.skip), first = order.customer.split(/[\s,]+/)[0];
    const total = send.reduce((s, l) => s + ships(l) * l.product.price, 0);
    const later = send.filter((l) => l.part);
    return [
      `Hi${first ? ' ' + first : ''},`, '',
      send.length ? 'Thanks for your order. Here’s what we have for you:' : 'Thanks for your email.', '',
      ...send.map((l) => `- ${many(ships(l), l.product.unit)}: ${l.product.name}, ${money(ships(l) * l.product.price)}`),
      ...(send.length ? ['', `Total: ${money(total)}`] : []),
      ...later.flatMap((l) => ['', `We have ${l.product.stock} of the ${l.product.name.toLowerCase()} today. The other ${l.qty - l.product.stock} will follow, and we’ll send you the date.`]),
      ...out.flatMap((l) => ['', l.product && !l.wrote ? `How many would you like of this one: ${l.product.name.toLowerCase()}?` : l.product ? `We’re short on ${l.product.name.toLowerCase()} right now. Would you like the ${l.product.stock} we have?` : `We don’t sell this one, sorry: ${l.item}.`]),
      ...(order.neededBy ? ['', `You asked for it by ${order.neededBy}. We’ll confirm the delivery day before it leaves.`] : []),
      '', 'Harbor Supply',
    ].join('\n');
  }

  async function ask(text) {
    try {
      const r = await fetch('/api/booking/demo/order', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ text }), credentials: 'omit', signal: AbortSignal.timeout(20000) });
      const d = r.ok ? await r.json() : null;
      return Array.isArray(d?.lines) ? d : null;
    } catch { return null; }
  }

  document.addEventListener('DOMContentLoaded', () => {
    const text = document.getElementById('d-text'), run = $('[data-run]'), picks = [...document.querySelectorAll('[data-sample]')];
    if (!text) return;
    document.querySelector('[data-catalog]').replaceChildren(...CATALOG.map((p) => { const tr = el('tr'); const th = el('th', p.name); th.scope = 'row'; tr.append(th, ...[['Price', `${money(p.price)} a ${p.unit}`], ['In stock', String(p.stock)]].map(([l, v]) => { const td = el('td'); td.dataset.l = l; td.append(el('span', v)); return td; })); return tr; }));
    $('[data-samples]').hidden = false;
    run.hidden = false;
    picks.forEach((b, i) => b.addEventListener('click', () => { text.value = SAMPLES[i]; picks.forEach((x) => x.setAttribute('aria-pressed', String(x === b))); }));
    text.addEventListener('input', () => picks.forEach((x) => x.setAttribute('aria-pressed', 'false')));
    run.addEventListener('click', async () => {
      if (!text.value.trim()) { text.focus(); return; }
      run.disabled = true;
      $('[data-result]').hidden = true;
      $('[data-wait]').hidden = false;
      $('[data-wait]').textContent = 'Reading…';
      const ai = await ask(text.value), found = ai ?? read(text.value);
      order = { customer: found.customer, neededBy: found.neededBy, lines: found.lines.map((l) => { const choices = match(l.item); return { item: l.item, wrote: l.quantity || 0, qty: l.quantity || 0, choices, product: choices.length === 1 ? choices[0] : null }; }) };
      $('[data-how]').textContent = ai ? 'Read by AI. Products, stock and prices come from the list below.' : 'The AI is off right now, so fixed rules read this one. They handle simple orders and miss odd wording.';
      $('[data-who]').textContent = [order.customer && `From: ${order.customer}`, order.neededBy && `Needed by: ${order.neededBy}`].filter(Boolean).join('. ');
      hideReply();
      draw();
      $('[data-wait]').hidden = true;
      $('[data-result]').hidden = false;
      run.disabled = false;
      $('[data-title]').focus({ preventScroll: innerWidth > 900 });
    });
    $('[data-approve]').addEventListener('click', () => { $('[data-mail]').value = reply(); $('[data-reply]').hidden = false; $('[data-mail]').focus(); });
  });
})();
