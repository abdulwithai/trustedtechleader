/* Your privacy choices: one switch, saved by consent.js. */
document.addEventListener('DOMContentLoaded', () => {
  const c = window.ttlConsent, sw = document.querySelector('[data-switch]'), now = document.querySelector('[data-now]'), gpc = document.querySelector('[data-gpc]');
  if (!c) return;
  const show = () => {
    const on = c.analyticsOn();
    sw.setAttribute('aria-checked', String(on));
    now.textContent = `Analytics is ${on ? 'on' : 'off'} in this browser. ${c.saved() ? 'You chose this.' : c.gpc() ? 'Your browser asked for this.' : on ? 'You haven’t chosen yet, so this is the usual setting where you are.' : 'It stays off unless you turn it on.'}`;
  };
  gpc.textContent = c.gpc() ? 'Your browser is sending this signal.' : 'Your browser isn’t sending this signal.';
  sw.hidden = false;
  sw.addEventListener('click', () => { c.choose(!c.analyticsOn()); show(); });
  document.addEventListener('click', (e) => { if (e.target.closest('[data-ttl-consent]')) setTimeout(show); });
  show();
});
