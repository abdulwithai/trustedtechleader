/*
 * Page behaviour for the whole site. No framework, no dependencies.
 *
 * Every word is already in the HTML. This file only shows, hides and updates it, using these attributes:
 *   data-show="path"            hide the element when the value is false
 *   data-text="path"            put the value in the element
 *   data-bind-NAME="a {path}"   set the attribute NAME
 *   data-click / input / enter / leave / key = "path"   run a handler
 * Values come from vals() of a View. A page with its own logic has a file in assets/js/pages/.
 */
(function () {
  'use strict';

  var EVENTS = { click: 'click', input: 'input', enter: 'mouseenter', leave: 'mouseleave', key: 'keydown' };

  function get(obj, path) {
    return path.split('.').reduce(function (o, k) { return o == null ? undefined : o[k]; }, obj);
  }

  class View {
    constructor(root) {
      this.root = root;
      this.state = {};
      this.binds = [];
    }

    mount() {
      var self = this;
      this.collect(this.root);
      this.root.querySelectorAll('*').forEach(function (el) { self.collect(el); });
      this.update();
      return this;
    }

    collect(el) {
      var self = this;
      if (this.root.tagName === 'MAIN' && el.closest('[data-view]')) return;
      Array.prototype.forEach.call(el.attributes, function (a) {
        if (a.name === 'data-show' || a.name === 'data-text') self.binds.push([el, a.name.slice(5), a.value]);
        else if (a.name.indexOf('data-bind-') === 0) self.binds.push([el, a.name.slice(10), a.value, true]);
        else if (EVENTS[a.name.slice(5)] && a.name.indexOf('data-') === 0) {
          el.addEventListener(EVENTS[a.name.slice(5)], function (e) {
            var fn = get(self.values, a.value);
            if (typeof fn === 'function') fn(e);
          });
        }
      });
    }

    set(patch) {
      Object.assign(this.state, patch);
      this.update();
    }

    vals() { return {}; }

    update() {
      var v = (this.values = this.vals(this.state));
      this.binds.forEach(function (b) {
        var el = b[0];
        if (b[1] === 'show') { el.toggleAttribute('hidden', !get(v, b[2])); return; } // .hidden does nothing on an SVG
        if (b[1] === 'text') {
          var t = String(get(v, b[2]));
          if (el.textContent !== t) el.textContent = t;
          return;
        }
        var value = b[2].replace(/\{([\w.]+)\}/g, function (m, p) { var x = get(v, p); return x == null ? '' : x; });
        if (b[1] === 'value') { if (el.value !== value) el.value = value; return; }
        if (el.getAttribute(b[1]) !== value) el.setAttribute(b[1], value);
      });
    }
  }

  /* A normal page: tab groups named in `tabs`, plus the question list (q0 to q15, one open at a time). */
  class Page extends View {
    constructor(root) {
      super(root);
      this.tabs = {};
      this.state = { q: 0, found: 'now' };
    }

    more() { return {}; }

    vals(s) {
      var self = this;
      var o = {};
      function item(key, i, toggles) {
        var on = s[key] === i;
        return { on: on, cls: on ? 'on' : '', pick: function () { var p = {}; p[key] = on && toggles ? -1 : i; self.set(p); } };
      }
      for (var i = 0; i < 16; i++) o['q' + i] = item('q', i, true);
      Object.keys(this.tabs).concat('play').forEach(function (g) {
        if (s[g] === undefined) s[g] = 0;
        for (var n = 0; n < (self.tabs[g] || 8); n++) o[g + n] = item(g, n, false);
      });
      o.gNow = s.found === 'now';
      o.gGoal = s.found === 'goal';
      o.gNowTap = function () { self.set({ found: 'now' }); };
      o.gGoalTap = function () { self.set({ found: 'goal' }); };
      return Object.assign(o, this.more(s));
    }
  }

  /* Header: large menus on wide screens, one panel on phones. */
  class Header extends View {
    constructor(root) {
      super(root);
      this.state = { open: '', sub: '' };
      this.hoverAt = 0;
    }

    vals(s) {
      var self = this;
      function close() { self.set({ open: '', sub: '' }); }
      function over(k) { return function () { if (s.open !== k && s.open !== 'mob') { self.hoverAt = Date.now(); self.set({ open: k }); } }; }
      function click(k) {
        return function () { self.set({ open: s.open === k && Date.now() - self.hoverAt > 500 ? '' : k }); };
      }
      function tap(k) { return function () { self.set({ sub: s.sub === k ? '' : k }); }; }
      var mob = s.open === 'mob';
      return {
        close: close,
        leave: function () { if (!mob) close(); },
        keys: function (e) {
          if (e.key !== 'Escape' || !s.open) return;
          var b = self.root.querySelector('[aria-expanded="true"]');
          close();
          if (b) b.focus();
        },
        svcOpen: s.open === 'svc', mktOpen: s.open === 'mkt', indOpen: s.open === 'ind', mobOpen: mob, mobShut: !mob,
        mobLabel: mob ? 'Close menu' : 'Open menu',
        svcClick: click('svc'), mktClick: click('mkt'), indClick: click('ind'),
        svcOver: over('svc'), mktOver: over('mkt'), indOver: over('ind'),
        mobTap: function () { self.set({ open: mob ? '' : 'mob', sub: '' }); },
        msOpen: s.sub === 'ms', mmOpen: s.sub === 'mm', miOpen: s.sub === 'mi',
        msTap: tap('ms'), mmTap: tap('mm'), miTap: tap('mi')
      };
    }
  }

  /* "Book a call" form: checks the two required fields, keeps the answers in this tab, then opens the calendar.
     Nothing is sent from here, and nothing personal goes in the address bar. */
  function bookForm(form) {
    function check(input) {
      var v = input.value.trim();
      var ok = input.type === 'email' ? /^[^@\s]+@[^@\s]+\.[^@\s]+$/.test(v) : !!v;
      var err = document.getElementById(input.id + '-er');
      input.classList.toggle('bad', !ok);
      input.setAttribute('aria-invalid', ok ? 'false' : 'true');
      err.hidden = ok;
      return ok;
    }
    var need = [form.elements.namedItem('name'), form.elements.namedItem('email')];
    need.forEach(function (i) { i.addEventListener('input', function () { if (i.classList.contains('bad')) check(i); }); });
    form.addEventListener('submit', function (e) {
      e.preventDefault();
      var bad = need.filter(function (i) { return !check(i); });
      if (bad.length) { bad[0].focus(); return; }
      var data = {};
      ['name', 'email', 'company', 'need'].forEach(function (k) { data[k] = form.elements.namedItem(k).value.trim(); });
      try { sessionStorage.setItem('ttl_prefill', JSON.stringify(data)); } catch (x) { /* the calendar asks again */ }
      location.href = form.getAttribute('data-to') || '/book/';
    });
  }

  var pageClass = Page;

  /* The small service pictures. On a page each plays once when it comes into view, and again when its card is
     pointed at. In the menus they stand still until their tile is pointed at or reached with the keyboard. */
  function scenes() {
    function replay(el) {
      if (el.getAnimations && el.getAnimations({ subtree: true }).some(function (a) { return a.playState === 'running'; })) return;
      el.classList.remove('on', 'wait');
      void el.offsetWidth;
      el.classList.add('on');
    }
    document.querySelectorAll('.card, .mt').forEach(function (box) {
      var el = box.querySelector('.sn');
      if (!el) return;
      box.addEventListener('mouseenter', function () { replay(el); });
      if (box.classList.contains('mt')) box.addEventListener('focus', function () { replay(el); });
    });
    if (!('IntersectionObserver' in window)) return;
    var io = new IntersectionObserver(function (seen) {
      seen.forEach(function (x) { if (x.isIntersecting) { x.target.classList.remove('wait'); io.unobserve(x.target); } });
    }, { threshold: 0.5 });
    document.querySelectorAll('main .sn, main .sq').forEach(function (el) { el.classList.add('wait'); io.observe(el); });
  }

  window.ui = { View: View, Page: Page, page: function (C) { pageClass = C; } };

  document.addEventListener('DOMContentLoaded', function () {
    var head = document.querySelector('[data-view="header"]');
    if (head) new Header(head).mount();
    var main = document.getElementById('main');
    if (main) window.ui.current = new pageClass(main).mount();
    document.querySelectorAll('[data-book-form]').forEach(bookForm);
    scenes();
  });
})();
