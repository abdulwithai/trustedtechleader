'use client';

import { useId, useState } from 'react';

type Props = {
  leadLabel: string;
  valueLabel: string;
  defaultLeads: number;
  defaultCloseRate: number;
  defaultValue: number;
};

const LIMITS = { leads: [0, 100000], rate: [0, 100], value: [0, 1000000] } as const;
const usd = new Intl.NumberFormat('en-US', { style: 'currency', currency: 'USD', maximumFractionDigits: 0 });
const count = new Intl.NumberFormat('en-US');

function clamp(n: number, [min, max]: readonly [number, number]) {
  return Math.min(max, Math.max(min, n));
}

function toNumber(raw: string, fallback: number) {
  // Strip formatting only. Anything else (signs, exponents, letters) is not a plain non-negative number.
  const cleaned = raw.replace(/[,$%\s]/g, '');
  if (!/^\d+(\.\d+)?$|^\.\d+$|^\d+\.$/.test(cleaned)) return fallback;
  return Number(cleaned);
}

/** "What is a lead worth": leads x close rate x value, per month and per year. Example numbers only. */
export default function ValueCalculator({ leadLabel, valueLabel, defaultLeads, defaultCloseRate, defaultValue }: Props) {
  const uid = useId();
  const [leadsRaw, setLeadsRaw] = useState(String(defaultLeads));
  const [rateRaw, setRateRaw] = useState(String(defaultCloseRate));
  const [valueRaw, setValueRaw] = useState(String(defaultValue));

  const leads = clamp(toNumber(leadsRaw, defaultLeads), LIMITS.leads);
  const rate = clamp(toNumber(rateRaw, defaultCloseRate), LIMITS.rate);
  const value = clamp(toNumber(valueRaw, defaultValue), LIMITS.value);
  const monthly = leads * (rate / 100) * value;
  const yearly = monthly * 12;
  // Screen readers hear the result only when a field is committed (blur) or reset, not on every keystroke.
  const [announced, setAnnounced] = useState('');
  const announceResult = () => setAnnounced(`Per month ${usd.format(monthly)}. Per year ${usd.format(yearly)}.`);

  const reset = () => {
    setLeadsRaw(String(defaultLeads));
    setRateRaw(String(defaultCloseRate));
    setValueRaw(String(defaultValue));
    setAnnounced(`Reset to example. Per month ${usd.format(defaultLeads * (defaultCloseRate / 100) * defaultValue)}. Per year ${usd.format(defaultLeads * (defaultCloseRate / 100) * defaultValue * 12)}.`);
  };

  return (
    <div className="ind-calc">
      <div className="ind-calc__inputs">
        <div className="ind-calc__field">
          <label className="ind-calc__label" htmlFor={`${uid}-leads`}>{leadLabel}</label>
          <input
            id={`${uid}-leads`}
            className="ind-calc__input"
            type="text"
            inputMode="numeric"
            autoComplete="off"
            value={leadsRaw}
            onChange={(e) => setLeadsRaw(e.target.value)}
            onBlur={() => { setLeadsRaw(String(leads)); announceResult(); }}
          />
        </div>
        <div className="ind-calc__field">
          <label className="ind-calc__label" htmlFor={`${uid}-rate`}>Close rate (percent of leads that buy)</label>
          <input
            id={`${uid}-rate`}
            className="ind-calc__input"
            type="text"
            inputMode="numeric"
            autoComplete="off"
            value={rateRaw}
            onChange={(e) => setRateRaw(e.target.value)}
            onBlur={() => { setRateRaw(String(rate)); announceResult(); }}
          />
        </div>
        <div className="ind-calc__field">
          <label className="ind-calc__label" htmlFor={`${uid}-value`}>{valueLabel} (USD)</label>
          <input
            id={`${uid}-value`}
            className="ind-calc__input"
            type="text"
            inputMode="numeric"
            autoComplete="off"
            value={valueRaw}
            onChange={(e) => setValueRaw(e.target.value)}
            onBlur={() => { setValueRaw(String(value)); announceResult(); }}
          />
        </div>
      </div>

      <p className="ind-calc__formula">
        {count.format(leads)} leads x {rate}% close rate x {usd.format(value)} = revenue at stake per month
      </p>

      <div className="ind-calc__out">
        <p className="ind-calc__stat">
          <span className="ind-calc__stat-label">Per month</span>
          <strong className="ind-calc__stat-value">{usd.format(monthly)}</strong>
        </p>
        <p className="ind-calc__stat">
          <span className="ind-calc__stat-label">Per year</span>
          <strong className="ind-calc__stat-value">{usd.format(yearly)}</strong>
        </p>
      </div>

      <p className="visually-hidden" aria-live="polite">{announced}</p>

      <div className="ind-calc__foot">
        <p className="ind-calc__note">Example numbers. Change them to yours.</p>
        <button type="button" className="ind-calc__reset" onClick={reset}>Reset example</button>
      </div>
    </div>
  );
}
