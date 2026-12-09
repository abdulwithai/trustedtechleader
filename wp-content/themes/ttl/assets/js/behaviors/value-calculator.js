/*
 * Behavior: "What is a lead worth" calculator. Port of src/components/industries/ValueCalculator.tsx.
 * Markup: .ind-calc with three input.ind-calc__input (leads, close rate %, value USD). The input's value attribute
 * is the example default (the React props). Output: .ind-calc__formula, two .ind-calc__stat-value (month, year),
 * a p[aria-live=polite].visually-hidden for announcements, and .ind-calc__reset.
 * Updates live on input. On blur the field is normalised to its clamped number and the result is announced.
 * Input rules match the source: commas, $, % and spaces are stripped; anything else falls back to the default.
 */
(function () {
  'use strict';

  var LIMITS = { leads: [0, 100000], rate: [0, 100], value: [0, 1000000] };
  var usd = new Intl.NumberFormat('en-US', { style: 'currency', currency: 'USD', maximumFractionDigits: 0 });
  var count = new Intl.NumberFormat('en-US');

  function clamp(n, range) {
    return Math.min(range[1], Math.max(range[0], n));
  }

  function toNumber(raw, fallback) {
    // Strip formatting only. Anything else (signs, exponents, letters) is not a plain non-negative number.
    var cleaned = String(raw).replace(/[,$%\s]/g, '');
    if (!/^\d+(\.\d+)?$|^\.\d+$|^\d+\.$/.test(cleaned)) return fallback;
    return Number(cleaned);
  }

  function setup(root) {
    var inputs = root.querySelectorAll('input.ind-calc__input');
    if (inputs.length < 3) return;
    var formula = root.querySelector('.ind-calc__formula');
    var stats = root.querySelectorAll('.ind-calc__stat-value');
    var announcer = root.querySelector('[aria-live="polite"]');
    var resetButton = root.querySelector('.ind-calc__reset');

    var fields = [
      { el: inputs[0], range: LIMITS.leads, def: Number(inputs[0].getAttribute('value')) },
      { el: inputs[1], range: LIMITS.rate, def: Number(inputs[1].getAttribute('value')) },
      { el: inputs[2], range: LIMITS.value, def: Number(inputs[2].getAttribute('value')) }
    ];

    function valueOf(field) {
      return clamp(toNumber(field.el.value, field.def), field.range);
    }

    function compute() {
      var leads = valueOf(fields[0]);
      var rate = valueOf(fields[1]);
      var value = valueOf(fields[2]);
      var monthly = leads * (rate / 100) * value;
      var yearly = monthly * 12;
      if (formula) {
        formula.textContent = count.format(leads) + ' leads x ' + rate + '% close rate x ' +
          usd.format(value) + ' = revenue at stake per month';
      }
      if (stats[0]) stats[0].textContent = usd.format(monthly);
      if (stats[1]) stats[1].textContent = usd.format(yearly);
      return { monthly: monthly, yearly: yearly };
    }

    function announce(text) {
      if (announcer) announcer.textContent = text;
    }

    fields.forEach(function (field) {
      field.el.addEventListener('input', compute);
      field.el.addEventListener('blur', function () {
        field.el.value = String(valueOf(field));
        var r = compute();
        announce('Per month ' + usd.format(r.monthly) + '. Per year ' + usd.format(r.yearly) + '.');
      });
    });

    if (resetButton) {
      resetButton.addEventListener('click', function () {
        fields.forEach(function (field) {
          field.el.value = String(field.def);
        });
        compute();
        var monthly = fields[0].def * (fields[1].def / 100) * fields[2].def;
        var yearly = monthly * 12;
        announce('Reset to example. Per month ' + usd.format(monthly) + '. Per year ' + usd.format(yearly) + '.');
      });
    }

    compute();
  }

  function init() {
    var roots = document.querySelectorAll('.ind-calc');
    for (var i = 0; i < roots.length; i++) setup(roots[i]);
  }

  if (document.readyState === 'loading') {
    document.addEventListener('DOMContentLoaded', init);
  } else {
    init();
  }
})();
