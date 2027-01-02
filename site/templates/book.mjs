// The booking calendar and "manage my call". booking.js and manage.js fill in the live parts.
const foot = (cfg) => `<div class="book-footer"><span>${cfg.name}</span><span class="book-footer__sep" aria-hidden="true">·</span><a href="/privacy/">Privacy policy</a><span class="book-footer__sep" aria-hidden="true">·</span><a href="mailto:${cfg.email}">${cfg.email}</a></div>`;
const icon = (d) => `<svg class="booking-icon" viewBox="0 0 24 24" aria-hidden="true" focusable="false" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round">${d}</svg>`;
const tick = icon('<path d="M5 12.5l4.5 4.5L19 7.5"></path>');

// One entry per kind of call. `type` matches booking-server/src/call-types.mjs, which sets the length.
const CALLS = {
  intro: { h1: 'Book a free 20-minute call', badge: 'FI', name: 'Free intro call', mins: 20,
    agenda: ['The job or the leads you want off your plate', 'Whether AI is a good fit, and why', 'What we’d do first. If we’re not a fit, we’ll say so'],
    trust: ['No payment or card needed', 'Reschedule or cancel before the call'],
    other: ['/book/security-audit/', 'Want your AI tools checked instead? Book a free security audit'] },
  audit: { h1: 'Book your free AI security audit', badge: 'SA', name: 'Free AI security audit', mins: 60,
    agenda: ['Which AI tools, apps and agents you use', 'What each one can open, send or delete', 'What to fix first. A written list follows'],
    trust: ['Bring someone who can sign in to your tools', 'You share your screen. We never ask for passwords', 'No payment or card needed', 'Reschedule or cancel before the call'],
    other: ['/book/', 'Just want to talk first? Book a 20-minute call'] },
  // A visibility check is an intro call with its own wording. The calendar and the server treat it as `intro`.
  visibility: { type: 'intro', h1: 'Book your free AI visibility check', badge: 'VC', name: 'Free AI visibility check', mins: 20,
    agenda: ['Who ChatGPT, Gemini, Perplexity and Google AI name for 10 questions your buyers ask', 'What they say about you, and whether it’s right', 'What we’d fix first'],
    trust: ['Add your website if you have one, so we can check it', 'You get a short written report to keep', 'No payment or card needed', 'Reschedule or cancel before the call'],
    other: ['/book/', 'Want help with something else? Book a 20-minute call'] },
};

export const bookPage = (cfg, type = 'intro') => { const c = CALLS[type]; return `<div class="book-wrap" data-call-type="${c.type ?? type}"${c.type ? ` data-check` : ''}><div class="book-main"><h1 class="visually-hidden">${c.h1}</h1>
<div class="book-card book-card--booking"><div class="book-card__body"><aside class="book-host" aria-label="About this call"><div class="book-host__who"><span class="book-avatar" aria-hidden="true">TT</span><h2 class="book-host__name">${cfg.name}</h2></div><p class="book-host__service"><span class="book-badge" aria-hidden="true">${c.badge}</span><span>${c.name}</span></p><p class="book-host__duration">${icon('<circle cx="12" cy="12" r="9"></circle><path d="M12 7v5l3 2"></path>')}${c.mins} mins</p>
<h3 class="book-host__subhead">What we’ll cover</h3><ol class="booking-agenda">${c.agenda.map((x) => `<li>${x}</li>`).join('')}</ol>
<ul class="booking-host__trust">${c.trust.map((x) => `<li>${tick}${x}</li>`).join('')}</ul><p class="book-host__other"><a href="${c.other[0]}">${c.other[1]}</a></p></aside>
<div class="book-panel"><div class="booking-widget"><section class="booking-step"><h2 class="booking-step__title booking-picker__heading">Select date and time</h2><p class="booking-status" role="status">Loading calendar…</p></section></div></div></div>${foot(cfg)}</div>
<noscript><p class="lead">The calendar needs JavaScript. Email <a href="mailto:${cfg.email}">${cfg.email}</a> and we’ll find a time together.</p></noscript></div></div>`; };

export const managePage = (cfg) => `<div class="book-wrap"><div class="book-main"><div class="book-card book-card--narrow"><div class="book-card__body book-card__body--single"><h1 class="book-title">Manage your call</h1><p class="booking-status" role="status">Loading your booking…</p></div>${foot(cfg)}</div></div></div>`;
