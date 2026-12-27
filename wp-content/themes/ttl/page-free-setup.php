<?php
/**
 * Template Name: Free setup landing page (page-free-setup.php)
 * Funnel page for /free-setup/. Single goal: book a call at /book/.
 * Title, description, canonical and robots still come from the page's _ttl_* meta (ttl-core/includes/seo.php).
 * EDIT PRICES HERE: placeholders chosen by the assistant, confirm with owner before launch.
 */
$ttl_fs_setup_regular = '$997'; // EDIT PRICES HERE: placeholders chosen by the assistant, confirm with owner before launch
$ttl_fs_monthly       = '$497'; // EDIT PRICES HERE: placeholders chosen by the assistant, confirm with owner before launch
get_header();
?>
<style>
/* Free setup page: all selectors prefixed .fs- */
.fs-hero{padding-block:24px 8px}
.fs-hero__panel{position:relative;overflow:hidden;display:grid;gap:40px;align-items:center;margin:0 auto;padding:clamp(28px,5vw,64px);border-radius:28px;color:var(--ttl-white);background:radial-gradient(circle at top right,rgba(47,75,255,.45),rgba(47,75,255,0) 45%),radial-gradient(circle at bottom left,rgba(47,75,255,.18),rgba(47,75,255,0) 50%),radial-gradient(rgba(255,255,255,.06) 1px,rgba(255,255,255,0) 1px) 0 0/22px 22px,var(--ink);box-shadow:0 24px 48px rgba(14,21,48,.2)}
@media (min-width:900px){.fs-hero__panel{grid-template-columns:1.1fr .9fr;gap:48px}}
@media (min-width:900px) and (max-width:1099px){.fs-notice{left:-40px}}
.fs-hero__ghost:hover{background:rgba(255,255,255,.1)}
.fs-hero__ghost:focus-visible,.fs-hero .btn:focus-visible{outline:3px solid #8fa0ff;outline-offset:3px}
#fs-includes-title{scroll-margin-top:96px}
.fs-hero__pill{display:inline-block;margin:0 0 18px;padding:6px 14px;border:1px solid rgba(255,255,255,.2);border-radius:999px;background:rgba(255,255,255,.08);color:#c9cde0;font-size:.85rem;font-weight:700}
.fs-hero h1{margin:0 0 16px;color:var(--ttl-white);font-size:clamp(2rem,4.2vw,3.25rem);line-height:1.1}
.fs-hero__free{color:#8fa0ff}
.fs-hero__lead{margin:0 0 28px;font-size:1.15rem;color:#c9cde0}
.fs-hero__actions{display:flex;flex-wrap:wrap;gap:12px}
.fs-hero__actions .btn,.fs-hero__ghost{display:inline-flex;align-items:center;justify-content:center;box-sizing:border-box;min-height:48px;padding:0 22px;border-radius:999px;font-weight:700;text-decoration:none}
.fs-hero__actions .btn--primary{background:var(--blue);color:var(--ttl-white)}
.fs-hero__ghost{border:1px solid rgba(255,255,255,.35);background:transparent;color:var(--ttl-white)}
.fs-hero__trust{display:flex;flex-wrap:wrap;gap:8px;list-style:none;margin:22px 0 0;padding:0}
.fs-hero__trust li{display:inline-flex;align-items:center;gap:6px;padding:6px 12px;border:1px solid rgba(255,255,255,.14);border-radius:999px;background:rgba(255,255,255,.08);color:var(--ttl-white);font-size:.85rem;font-weight:600}
.fs-hero__trust svg{flex:none;width:14px;height:14px;color:#8fd6b4}
.fs-hero__visual{position:relative;justify-self:center;width:100%;padding:40px 0 36px}
.fs-hero__phone{position:relative;width:min(290px,78vw);max-width:100%;margin:0 auto}
.fs-phone{box-sizing:border-box;display:flex;flex-direction:column;width:100%;min-height:min(520px,150vw);padding:20px 14px 16px;background:var(--ttl-white);border:10px solid #27335c;border-radius:40px;box-shadow:0 30px 80px rgba(47,75,255,.35)}
.fs-phone__head{font-size:.85rem;font-weight:700;color:var(--ink);text-align:center;padding-bottom:10px;margin-bottom:14px;border-bottom:1px solid var(--ttl-border)}
.fs-msg{max-width:84%;margin:0 0 10px;padding:10px 12px;border-radius:16px;font-size:.92rem;line-height:1.35}
.fs-msg--in{background:var(--ttl-tint);color:var(--ink);border-bottom-left-radius:4px}
.fs-msg--out{margin-left:auto;background:var(--blue);color:var(--ttl-white);border-bottom-right-radius:4px}
.fs-link{font-weight:700;text-decoration:underline;text-underline-offset:3px;overflow-wrap:anywhere}
.fs-tag{display:table;margin:2px 0 0 auto;padding:4px 9px;border-radius:999px;background:rgba(47,75,255,.1);color:var(--blue);font-size:.74rem;font-weight:700}
.fs-phone__input{margin-top:auto;height:34px;border:1px solid var(--ttl-border);border-radius:999px;background:var(--paper)}
.fs-notice{position:absolute;z-index:2;top:-34px;left:-72px;display:grid;gap:2px;max-width:200px;padding:10px 12px;background:var(--ttl-white);border:1px solid var(--ttl-border);border-radius:14px;box-shadow:0 12px 28px rgba(14,21,48,.3);color:var(--ink);font-size:.82rem;line-height:1.3}
.fs-notice__top{display:flex;align-items:center;gap:6px}
.fs-notice__dot{flex:none;width:8px;height:8px;border-radius:50%;background:var(--blue)}
.fs-notice__sub{color:var(--ttl-stone-text)}
.fs-badge{position:absolute;z-index:2;top:-14px;right:-24px;padding:8px 14px;background:var(--blue);color:var(--ttl-white);border-radius:999px;font-size:.95rem;font-weight:700;box-shadow:0 10px 22px rgba(47,75,255,.45)}
.fs-booked-card{position:absolute;z-index:2;right:-24px;bottom:-24px;display:flex;align-items:center;gap:8px;padding:9px 12px;background:var(--ttl-white);border:1px solid var(--ttl-border);border-radius:14px;box-shadow:0 12px 28px rgba(14,21,48,.3);color:var(--ink);font-size:.82rem;font-weight:700;white-space:nowrap}
.fs-booked__dot{flex:none;width:8px;height:8px;border-radius:50%;background:#1f9d4c}
@media (max-width:599px){
  .fs-notice{left:-8px;top:-30px}
  .fs-badge{right:-8px}
  .fs-booked-card{right:-8px}
}
@keyframes fs-float{0%,100%{transform:translateY(0)}50%{transform:translateY(-6px)}}
@media (prefers-reduced-motion:no-preference){
  .fs-badge{animation:fs-float 7s ease-in-out infinite}
  .fs-notice{animation:fs-float 7s ease-in-out 1.2s infinite}
  .fs-booked-card{animation:fs-float 7s ease-in-out 2.4s infinite}
}

.fs-flow{display:grid;grid-template-columns:repeat(2,minmax(0,1fr));gap:14px;align-items:center}
.fs-step{position:relative;display:flex;flex-direction:column;align-items:center;gap:10px;padding:26px 12px 20px;background:var(--ttl-white);border:1px solid var(--ttl-border);border-radius:16px;text-align:center;font-weight:700;color:var(--ink)}
.fs-step__num{position:absolute;top:8px;left:10px;width:22px;height:22px;border-radius:50%;background:var(--ink);color:var(--ttl-white);font-size:.75rem;line-height:22px;text-align:center}
.fs-step svg{width:34px;height:34px;color:var(--blue)}
.fs-flow__arrow{display:none;color:var(--ink)}
.fs-flow__arrow svg{width:24px;height:24px}
@media (min-width:760px){
  .fs-flow{grid-template-columns:minmax(0,1fr) 28px minmax(0,1fr) 28px minmax(0,1fr) 28px minmax(0,1fr)}
  .fs-flow__arrow{display:block}
}

.fs-board-box{padding:0}
.fs-board-title{margin:0 0 12px;font-size:1.1rem;color:var(--ink)}
.fs-board{display:grid;grid-template-columns:repeat(2,minmax(0,1fr));gap:12px;min-width:0;padding:16px;background:var(--ttl-white);border:1px solid var(--ttl-border);border-radius:18px}
@media (min-width:640px){.fs-board{grid-template-columns:repeat(4,minmax(0,1fr))}}
.fs-col{display:grid;align-content:start;gap:8px;min-width:0;min-height:150px;padding:10px;background:var(--paper);border-radius:12px}
.fs-col__head{display:flex;justify-content:space-between;font-size:.82rem;font-weight:700;color:var(--ink)}
.fs-col__count{color:var(--ttl-stone-text)}
.fs-lead{display:grid;gap:5px;min-width:0;padding:9px;background:var(--ttl-white);border:1px solid var(--ttl-border);border-radius:10px}
.fs-lead__top{display:flex;align-items:center;gap:6px;min-width:0}
.fs-dot{width:8px;height:8px;border-radius:50%;flex:none}
.fs-avatar{display:grid;place-items:center;flex:none;width:22px;height:22px;border-radius:50%;background:var(--ttl-tint);color:var(--ink);font-size:.6rem;font-weight:700}
.fs-lead__name{font-size:.82rem;font-weight:700;color:var(--ink);overflow-wrap:anywhere}
.fs-lead__tag{font-size:.72rem;color:var(--ttl-stone-text)}
.fs-dot--blue{background:var(--blue)}
.fs-dot--green{background:#1f8a5b}
.fs-dot--orange{background:#d9702b}
.fs-dot--violet{background:#7a4fd6}
.fs-board-caption{margin:8px 0 0;font-size:.82rem;color:var(--ttl-stone-text)}

.fs-tiles{display:grid;grid-template-columns:repeat(2,minmax(0,1fr));gap:14px;list-style:none;margin:0;padding:0}
@media (min-width:900px){.fs-tiles{grid-template-columns:repeat(3,minmax(0,1fr));gap:20px}}
.fs-tile{display:grid;align-content:start;gap:14px;min-width:0;padding:14px 14px 18px;background:var(--ttl-white);border:1px solid var(--ttl-border);border-radius:18px}
.fs-tile h3{margin:0;font-size:1rem;color:var(--ink)}
.fs-vig{display:grid;place-items:center;height:128px;padding:12px;background:var(--paper);border-radius:12px;overflow:hidden}
.fs-vig__card{display:flex;align-items:center;gap:10px;width:100%;max-width:190px;padding:10px;background:var(--ttl-white);border:1px solid var(--ttl-border);border-radius:10px}
.fs-vig__av{flex:none;width:32px;height:32px;border-radius:50%;background:var(--blue)}
.fs-vig__bars{display:grid;gap:6px;flex:1;min-width:0}
.fs-bar{height:7px;border-radius:4px;background:var(--ttl-tint)}
.fs-vig__cols{display:grid;grid-template-columns:repeat(3,minmax(0,1fr));gap:6px;width:100%;max-width:200px}
.fs-vig__col{display:grid;align-content:start;gap:5px;padding:6px;background:var(--ttl-white);border-radius:8px}
.fs-chip{height:10px;border-radius:5px;background:var(--blue)}
.fs-chip--g{background:#1f8a5b}
.fs-chip--o{background:#d9702b}
.fs-vig__flow{display:flex;align-items:center;gap:8px}
.fs-vig__form{display:grid;align-content:start;gap:5px;width:70px;height:62px;padding:8px;background:var(--ttl-white);border:1px solid var(--ttl-border);border-radius:8px}
.fs-vig__crm{padding:8px 9px;background:var(--ink);color:var(--ttl-white);border-radius:8px;font-size:.72rem;font-weight:700}
.fs-vig__flow svg{width:18px;height:18px;color:var(--ink)}
.fs-vig__bub{width:78%;padding:7px 9px;border-radius:10px;display:grid;gap:4px}
.fs-vig__bub--in{background:var(--ttl-white);border:1px solid var(--ttl-border);justify-self:start}
.fs-vig__bub--out{background:var(--blue);justify-self:end}
.fs-vig__bub--out .fs-bar{background:rgba(255,255,255,.7)}
.fs-vig__remind{display:grid;justify-items:center;gap:8px}
.fs-vig__remind svg{width:40px;height:40px;color:var(--ink)}
.fs-vig__chip{padding:5px 10px;border-radius:999px;background:var(--ttl-white);border:1px solid var(--blue);color:var(--blue);font-size:.72rem;font-weight:700}
.fs-vig__screen{position:relative;width:150px;height:90px;background:var(--ink);border-radius:8px}
.fs-vig__play{position:absolute;left:50%;top:50%;transform:translate(-40%,-50%);width:0;height:0;border-top:11px solid transparent;border-bottom:11px solid transparent;border-left:17px solid var(--ttl-white)}

.fs-split-img{display:grid;gap:28px;align-items:center}
@media (min-width:860px){.fs-split-img{grid-template-columns:1fr 1fr;gap:56px}}
.fs-photo{position:relative;margin:0;aspect-ratio:4/3;border-radius:22px;overflow:hidden;background:var(--ink)}
.fs-photo img{position:absolute;inset:0;width:100%;height:100%;object-fit:cover;display:block}
.fs-numbers{display:grid;gap:18px;list-style:none;margin:0;padding:0}
.fs-numbers li{display:flex;align-items:center;gap:18px}
.fs-num{min-width:56px;font-size:3.25rem;font-weight:700;line-height:1;color:var(--blue)}
.fs-numbers__text{font-size:1.2rem;font-weight:700;color:var(--ink)}

.fs-photos{display:grid;grid-template-columns:repeat(2,minmax(0,1fr));gap:12px;list-style:none;margin:0;padding:0}
@media (min-width:860px){.fs-photos{grid-template-columns:repeat(3,minmax(0,1fr));gap:20px}}
.fs-photo-tile{position:relative;margin:0;aspect-ratio:4/3;border-radius:18px;overflow:hidden;background:var(--ink)}
.fs-photo-tile img{position:absolute;inset:0;width:100%;height:100%;object-fit:cover;display:block}
.fs-photo-tile::after{content:"";position:absolute;inset:0;background:linear-gradient(to top,rgba(14,21,48,.88) 0%,rgba(14,21,48,0) 60%)}
.fs-photo-tile__label{position:absolute;left:12px;bottom:10px;z-index:1;color:#fff;font-size:1rem;font-weight:700}

.fs-price-wrap{display:grid;gap:32px;align-items:center}
@media (min-width:900px){.fs-price-wrap{grid-template-columns:1.1fr .9fr;gap:48px}}
.fs-price-card{max-width:520px;width:100%;margin:0 auto;padding:36px 24px;background:var(--ink);color:var(--ttl-white);border-radius:24px;text-align:center;box-shadow:0 24px 48px rgba(14,21,48,.2)}
.fs-price-card__tag{margin:0;font-size:.85rem;font-weight:700;letter-spacing:.06em;text-transform:uppercase;color:#c9cde0}
.fs-price{margin:8px 0 0;font-size:clamp(3rem,12vw,4.25rem);font-weight:700;line-height:1}
.fs-price s{margin-right:10px;font-size:.45em;font-weight:400;color:#c9cde0}
.fs-chips{display:flex;flex-wrap:wrap;justify-content:center;gap:8px;list-style:none;margin:22px 0 0;padding:0}
.fs-chips li{padding:6px 12px;border-radius:999px;background:rgba(255,255,255,.12);font-size:.85rem;font-weight:700}
.fs-chips li::before{content:"\2713\00a0";color:#8fd6b4}
.fs-divider{height:1px;margin:24px 0;background:rgba(255,255,255,.2)}
.fs-price-card p{margin:0 0 10px}
.fs-price-card__note{font-size:.9rem;color:#c9cde0}
.fs-price-card .btn{margin-top:14px}
.fs-mail{width:100%;max-width:440px;margin:0 auto;overflow:hidden;background:var(--ttl-white);border:1px solid var(--ttl-border);border-radius:20px;box-shadow:0 20px 40px rgba(14,21,48,.12)}
.fs-mail__bar{display:flex;gap:6px;padding:12px 14px;background:var(--paper)}
.fs-mail__bar span{width:9px;height:9px;border-radius:50%;background:var(--ttl-border)}
.fs-mail__body{display:grid;gap:10px;padding:18px}
.fs-mail__from{font-size:.82rem;color:var(--ttl-stone-text)}
.fs-mail__from strong{color:var(--ink)}
.fs-mail__subj{font-size:1.05rem;font-weight:700;color:var(--ink)}
.fs-mail__line{height:9px;border-radius:5px;background:var(--ttl-tint)}
.fs-mail__line--short{width:60%}
.fs-mail__btn{justify-self:start;margin-top:4px;padding:10px 18px;background:var(--blue);color:var(--ttl-white);border-radius:999px;font-size:.92rem;font-weight:700}
.fs-mail__tag{justify-self:start;padding:4px 9px;border-radius:999px;background:rgba(47,75,255,.1);color:var(--blue);font-size:.74rem;font-weight:700}

.fs-cta{position:relative;isolation:isolate;padding:88px 0;background:var(--ink) url("/media/hero/open-1200.webp") center/cover no-repeat;color:#fff;text-align:center}
.fs-cta::before{content:"";position:absolute;inset:0;z-index:-1;background:rgba(14,21,48,.7)}
.fs-cta h2{margin:0 auto 28px;max-width:20ch;color:#fff}
.fs-cta__actions{display:grid;justify-items:center;gap:16px}
.fs-cta__link{color:#fff;font-weight:700;text-decoration:underline;text-underline-offset:3px}
</style>
<main id="main"><script type="application/ld+json">{"@context":"https://schema.org","@type":"FAQPage","mainEntity":[{"@type":"Question","name":"Is it really free?","acceptedAnswer":{"@type":"Answer","text":"Yes, the one-time setup is $0."}},{"@type":"Question","name":"Do I have to keep paying?","acceptedAnswer":{"@type":"Answer","text":"There is no long-term contract, and a monthly plan ends with 30 days’ written notice."}},{"@type":"Question","name":"Whose account is it?","acceptedAnswer":{"@type":"Answer","text":"Yours. Every account we set up is opened in your name."}},{"@type":"Question","name":"How fast?","acceptedAnswer":{"@type":"Answer","text":"First deliverables arrive within 7 days of kickoff."}},{"@type":"Question","name":"What CRM do you use?","acceptedAnswer":{"@type":"Answer","text":"We pick the CRM that fits you and explain why on the call."}}]}</script>

<!-- 1. Hero -->
<section class="section fs-hero" aria-labelledby="fs-hero-title">
  <div class="container">
    <div class="fs-hero__panel">
      <div>
        <p class="fs-hero__pill">Free one-time setup</p>
        <h1 id="fs-hero-title"><span class="fs-hero__free">Free</span> CRM and lead follow-up setup.</h1>
        <p class="fs-hero__lead">$0 setup. Every new lead gets a reply in seconds.</p>
        <div class="fs-hero__actions">
          <a class="btn btn--primary" href="/book/">Book your free setup call</a>
          <a class="fs-hero__ghost" href="#fs-includes-title">See what's included</a>
        </div>
        <ul class="fs-hero__trust" role="list">
          <li><svg viewBox="0 0 16 16" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true" focusable="false"><path d="M3 8.5l3.2 3.2L13 4.5"/></svg>No long-term contract</li>
          <li><svg viewBox="0 0 16 16" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true" focusable="false"><path d="M3 8.5l3.2 3.2L13 4.5"/></svg>Accounts in your name</li>
          <li><svg viewBox="0 0 16 16" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true" focusable="false"><path d="M3 8.5l3.2 3.2L13 4.5"/></svg>First deliverables in 7 days</li>
        </ul>
      </div>
      <div class="fs-hero__visual" role="img" aria-label="Example: a new lead gets an instant text reply and books a time">
        <div class="fs-hero__phone">
          <div class="fs-phone" aria-hidden="true">
            <div class="fs-phone__head">Your team</div>
            <div class="fs-msg fs-msg--in">Hi, do you have time this week for a quote?</div>
            <div class="fs-msg fs-msg--out">Thanks for reaching out! Pick a time here: <span class="fs-link">book.yourbusiness.com</span></div>
            <span class="fs-tag">Sent instantly</span>
            <div class="fs-msg fs-msg--in" style="margin-top:14px">Great, Thursday at 10 works.</div>
            <div class="fs-msg fs-msg--out">You are booked for Thursday at 10:00. See you then!</div>
            <div class="fs-phone__input"></div>
          </div>
          <div class="fs-notice" aria-hidden="true">
            <div class="fs-notice__top"><span class="fs-notice__dot"></span><strong>New lead</strong></div>
            <span class="fs-notice__sub">Website form · just now</span>
          </div>
          <div class="fs-badge" aria-hidden="true">$0 setup</div>
          <div class="fs-booked-card" aria-hidden="true"><span class="fs-booked__dot"></span>Booked · Thu 10:00</div>
        </div>
      </div>
    </div>
  </div>
</section>

<!-- 2. Flow strip -->
<section class="section" aria-labelledby="fs-flow-title">
  <div class="container">
    <h2 id="fs-flow-title" class="visually-hidden">How a lead moves through the setup</h2>
    <div class="fs-flow">
      <div class="fs-step">
        <span class="fs-step__num" aria-hidden="true">1</span>
        <svg viewBox="0 0 40 40" fill="none" stroke="currentColor" stroke-width="2.5" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true" focusable="false"><rect x="6" y="8" width="28" height="24" rx="4"/><path d="M12 15h16M12 21h10"/></svg>
        <span>Form or ad</span>
      </div>
      <span class="fs-flow__arrow" aria-hidden="true"><svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.5" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true" focusable="false"><path d="M4 12h15M13 6l6 6-6 6"/></svg></span>
      <div class="fs-step">
        <span class="fs-step__num" aria-hidden="true">2</span>
        <svg viewBox="0 0 40 40" fill="none" stroke="currentColor" stroke-width="2.5" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true" focusable="false"><circle cx="15" cy="14" r="5"/><circle cx="27" cy="14" r="5"/><path d="M6 32c1-6 4-8 9-8s8 2 9 8M22 32c1-6 4-8 9-8"/></svg>
        <span>CRM</span>
      </div>
      <span class="fs-flow__arrow" aria-hidden="true"><svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.5" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true" focusable="false"><path d="M4 12h15M13 6l6 6-6 6"/></svg></span>
      <div class="fs-step">
        <span class="fs-step__num" aria-hidden="true">3</span>
        <svg viewBox="0 0 40 40" fill="none" stroke="currentColor" stroke-width="2.5" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true" focusable="false"><path d="M6 10h28v16H17l-7 6v-6H6z"/><path d="M14 18h12"/></svg>
        <span>Instant reply</span>
      </div>
      <span class="fs-flow__arrow" aria-hidden="true"><svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.5" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true" focusable="false"><path d="M4 12h15M13 6l6 6-6 6"/></svg></span>
      <div class="fs-step">
        <span class="fs-step__num" aria-hidden="true">4</span>
        <svg viewBox="0 0 40 40" fill="none" stroke="currentColor" stroke-width="2.5" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true" focusable="false"><rect x="6" y="8" width="28" height="26" rx="4"/><path d="M6 16h28M13 4v8M27 4v8M14 25l4 4 8-8"/></svg>
        <span>Booked call</span>
      </div>
    </div>
  </div>
</section>

<!-- 3. CRM board -->
<section class="section section--tint" aria-labelledby="fs-crm-title">
  <div class="container">
    <h2 id="fs-crm-title" style="margin-bottom:24px">Every lead in one pipeline.</h2>
    <div class="fs-board-box">
      <h3 class="fs-board-title">Your pipeline</h3>
      <div class="fs-board" role="img" aria-label="Example data: CRM pipeline with four stages">
        <div class="fs-col">
          <div class="fs-col__head"><span>New</span><span class="fs-col__count">2</span></div>
          <div class="fs-lead"><div class="fs-lead__top"><span class="fs-dot fs-dot--blue"></span><span class="fs-avatar">JR</span><span class="fs-lead__name">J. Rivera</span></div><span class="fs-lead__tag">HVAC</span></div>
          <div class="fs-lead"><div class="fs-lead__top"><span class="fs-dot fs-dot--orange"></span><span class="fs-avatar">MC</span><span class="fs-lead__name">M. Chen</span></div><span class="fs-lead__tag">Med spa</span></div>
        </div>
        <div class="fs-col">
          <div class="fs-col__head"><span>Contacted</span><span class="fs-col__count">2</span></div>
          <div class="fs-lead"><div class="fs-lead__top"><span class="fs-dot fs-dot--green"></span><span class="fs-avatar">DK</span><span class="fs-lead__name">D. Kim</span></div><span class="fs-lead__tag">Dental</span></div>
          <div class="fs-lead"><div class="fs-lead__top"><span class="fs-dot fs-dot--violet"></span><span class="fs-avatar">AP</span><span class="fs-lead__name">A. Patel</span></div><span class="fs-lead__tag">Electrical</span></div>
        </div>
        <div class="fs-col">
          <div class="fs-col__head"><span>Quote sent</span><span class="fs-col__count">1</span></div>
          <div class="fs-lead"><div class="fs-lead__top"><span class="fs-dot fs-dot--blue"></span><span class="fs-avatar">SL</span><span class="fs-lead__name">S. Lopez</span></div><span class="fs-lead__tag">Plumbing</span></div>
        </div>
        <div class="fs-col">
          <div class="fs-col__head"><span>Booked</span><span class="fs-col__count">2</span></div>
          <div class="fs-lead"><div class="fs-lead__top"><span class="fs-dot fs-dot--green"></span><span class="fs-avatar">RB</span><span class="fs-lead__name">R. Brooks</span></div><span class="fs-lead__tag">Roofing</span></div>
          <div class="fs-lead"><div class="fs-lead__top"><span class="fs-dot fs-dot--orange"></span><span class="fs-avatar">TN</span><span class="fs-lead__name">T. Nguyen</span></div><span class="fs-lead__tag">Law firm</span></div>
        </div>
      </div>
      <p class="fs-board-caption">Example data</p>
    </div>
  </div>
</section>

<!-- 4. What is included -->
<section class="section" aria-labelledby="fs-includes-title">
  <div class="container">
    <h2 id="fs-includes-title" style="margin-bottom:24px">What the free setup includes</h2>
    <ul class="fs-tiles" role="list">
      <li class="fs-tile">
        <div class="fs-vig" aria-hidden="true"><div class="fs-vig__card"><span class="fs-vig__av"></span><div class="fs-vig__bars"><span class="fs-bar" style="width:80%"></span><span class="fs-bar" style="width:55%"></span></div></div></div>
        <h3>CRM in your name</h3>
      </li>
      <li class="fs-tile">
        <div class="fs-vig" aria-hidden="true"><div class="fs-vig__cols"><div class="fs-vig__col"><span class="fs-chip"></span><span class="fs-chip"></span></div><div class="fs-vig__col"><span class="fs-chip fs-chip--g"></span></div><div class="fs-vig__col"><span class="fs-chip fs-chip--o"></span><span class="fs-chip fs-chip--o"></span></div></div></div>
        <h3>Pipeline stages</h3>
      </li>
      <li class="fs-tile">
        <div class="fs-vig" aria-hidden="true"><div class="fs-vig__flow"><div class="fs-vig__form"><span class="fs-bar"></span><span class="fs-bar" style="width:70%"></span><span class="fs-bar" style="width:50%"></span></div><svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.5" stroke-linecap="round" stroke-linejoin="round" focusable="false"><path d="M4 12h15M13 6l6 6-6 6"/></svg><span class="fs-vig__crm">CRM</span></div></div>
        <h3>Forms and ads connected</h3>
      </li>
      <li class="fs-tile">
        <div class="fs-vig" aria-hidden="true"><div class="fs-vig__bars" style="width:100%;max-width:200px;gap:8px"><div class="fs-vig__bub fs-vig__bub--in"><span class="fs-bar"></span><span class="fs-bar" style="width:60%"></span></div><div class="fs-vig__bub fs-vig__bub--out"><span class="fs-bar"></span><span class="fs-bar" style="width:70%"></span></div></div></div>
        <h3>Instant email and text reply</h3>
      </li>
      <li class="fs-tile">
        <div class="fs-vig" aria-hidden="true"><div class="fs-vig__remind"><svg viewBox="0 0 40 40" fill="none" stroke="currentColor" stroke-width="2.5" stroke-linecap="round" stroke-linejoin="round" focusable="false"><path d="M10 28V18a10 10 0 0 1 20 0v10l3 4H7z"/><path d="M17 36h6"/></svg><span class="fs-vig__chip">Follow up today</span></div></div>
        <h3>Follow-up reminders</h3>
      </li>
      <li class="fs-tile">
        <div class="fs-vig" aria-hidden="true"><div class="fs-vig__screen"><span class="fs-vig__play"></span></div></div>
        <h3>30-min team walkthrough</h3>
      </li>
    </ul>
  </div>
</section>

<!-- 5. How it works: image split -->
<section class="section section--tint" aria-labelledby="fs-how-title">
  <div class="container fs-split-img">
    <figure class="fs-photo">
      <img src="/media/service/automation/hero.webp" width="1600" height="1067" loading="lazy" decoding="async" alt="A workflow sketched on a whiteboard">
    </figure>
    <div>
      <h2 id="fs-how-title" style="margin-bottom:24px">How it works</h2>
      <ol class="fs-numbers" role="list">
        <li><span class="fs-num"><span class="visually-hidden">Step </span>1</span><span class="fs-numbers__text">Book a 20-min call</span></li>
        <li><span class="fs-num"><span class="visually-hidden">Step </span>2</span><span class="fs-numbers__text">First deliverables in 7 days</span></li>
        <li><span class="fs-num"><span class="visually-hidden">Step </span>3</span><span class="fs-numbers__text">You go live</span></li>
      </ol>
    </div>
  </div>
</section>

<!-- 6. Industry photo grid -->
<section class="section" aria-labelledby="fs-industry-title">
  <div class="container">
    <h2 id="fs-industry-title" style="margin-bottom:24px">Built for service businesses</h2>
    <ul class="fs-photos" role="list">
      <li class="fs-photo-tile"><img src="/media/industry-cards/hvac.webp" width="640" height="400" loading="lazy" decoding="async" alt="HVAC"><span class="fs-photo-tile__label" aria-hidden="true">HVAC</span></li>
      <li class="fs-photo-tile"><img src="/media/industry-cards/plumbing.webp" width="640" height="400" loading="lazy" decoding="async" alt="Plumbing"><span class="fs-photo-tile__label" aria-hidden="true">Plumbing</span></li>
      <li class="fs-photo-tile"><img src="/media/industry-cards/roofing.webp" width="640" height="400" loading="lazy" decoding="async" alt="Roofing"><span class="fs-photo-tile__label" aria-hidden="true">Roofing</span></li>
      <li class="fs-photo-tile"><img src="/media/industry-cards/dental.webp" width="640" height="400" loading="lazy" decoding="async" alt="Dental"><span class="fs-photo-tile__label" aria-hidden="true">Dental</span></li>
      <li class="fs-photo-tile"><img src="/media/industry-cards/med-spas.webp" width="640" height="400" loading="lazy" decoding="async" alt="Med spas"><span class="fs-photo-tile__label" aria-hidden="true">Med spas</span></li>
      <li class="fs-photo-tile"><img src="/media/industry-cards/law-firms.webp" width="640" height="400" loading="lazy" decoding="async" alt="Law firms"><span class="fs-photo-tile__label" aria-hidden="true">Law firms</span></li>
    </ul>
  </div>
</section>

<!-- 7. Pricing -->
<section class="section section--tint" aria-labelledby="fs-pricing-title">
  <div class="container">
    <h2 id="fs-pricing-title" class="visually-hidden">Simple pricing</h2>
    <div class="fs-price-wrap">
      <div class="fs-price-card">
        <p class="fs-price-card__tag">One-time setup</p>
        <p class="fs-price"><span class="visually-hidden">Regular price </span><s><?php echo esc_html( $ttl_fs_setup_regular ); ?></s><span class="visually-hidden"> Now </span>$0</p>
        <ul class="fs-chips" role="list">
          <li>CRM</li>
          <li>Pipeline</li>
          <li>Auto-replies</li>
          <li>Walkthrough</li>
        </ul>
        <div class="fs-divider" aria-hidden="true"></div>
        <p>Optional monthly plan from <?php echo esc_html( $ttl_fs_monthly ); ?>/month, quoted in writing after the call.</p>
        <p class="fs-price-card__note">Month-to-month. Ends with 30 days’ written notice. Ad spend and software fees are paid to providers.</p>
        <p><a class="btn btn--primary" href="/book/">Claim free setup</a></p>
      </div>
      <div class="fs-mail" role="img" aria-label="Example auto-reply email">
        <div aria-hidden="true">
          <div class="fs-mail__bar"><span></span><span></span><span></span></div>
          <div class="fs-mail__body">
            <p class="fs-mail__from" style="margin:0">From: <strong>Your business</strong></p>
            <p class="fs-mail__subj" style="margin:0">Thanks, we got your request</p>
            <span class="fs-mail__line"></span>
            <span class="fs-mail__line fs-mail__line--short"></span>
            <span class="fs-mail__btn">Pick a time</span>
            <span class="fs-mail__tag">Sent 0:01 after the form</span>
          </div>
        </div>
      </div>
    </div>
  </div>
</section>

<!-- 8. FAQ -->
<section class="section" aria-labelledby="faq">
  <div class="container container--narrow">
    <div class="services-head"><h2 id="faq">Questions</h2></div>
    <details class="faq__item"><summary class="faq__q"><h3 style="margin:0;font:inherit;letter-spacing:inherit;color:inherit;text-wrap:wrap">Is it really free?</h3><svg class="faq__chev" viewBox="0 0 20 20" fill="none" stroke="currentColor" stroke-width="2" aria-hidden="true"><path d="M4 7l6 6 6-6" stroke-linecap="round" stroke-linejoin="round"></path></svg></summary><div class="faq__a"><p>Yes, the one-time setup is $0.</p></div></details><details class="faq__item"><summary class="faq__q"><h3 style="margin:0;font:inherit;letter-spacing:inherit;color:inherit;text-wrap:wrap">Do I have to keep paying?</h3><svg class="faq__chev" viewBox="0 0 20 20" fill="none" stroke="currentColor" stroke-width="2" aria-hidden="true"><path d="M4 7l6 6 6-6" stroke-linecap="round" stroke-linejoin="round"></path></svg></summary><div class="faq__a"><p>There is no long-term contract, and a monthly plan ends with 30 days’ written notice.</p></div></details><details class="faq__item"><summary class="faq__q"><h3 style="margin:0;font:inherit;letter-spacing:inherit;color:inherit;text-wrap:wrap">Whose account is it?</h3><svg class="faq__chev" viewBox="0 0 20 20" fill="none" stroke="currentColor" stroke-width="2" aria-hidden="true"><path d="M4 7l6 6 6-6" stroke-linecap="round" stroke-linejoin="round"></path></svg></summary><div class="faq__a"><p>Yours. Every account we set up is opened in your name.</p></div></details><details class="faq__item"><summary class="faq__q"><h3 style="margin:0;font:inherit;letter-spacing:inherit;color:inherit;text-wrap:wrap">How fast?</h3><svg class="faq__chev" viewBox="0 0 20 20" fill="none" stroke="currentColor" stroke-width="2" aria-hidden="true"><path d="M4 7l6 6 6-6" stroke-linecap="round" stroke-linejoin="round"></path></svg></summary><div class="faq__a"><p>First deliverables arrive within 7 days of kickoff.</p></div></details><details class="faq__item"><summary class="faq__q"><h3 style="margin:0;font:inherit;letter-spacing:inherit;color:inherit;text-wrap:wrap">What CRM do you use?</h3><svg class="faq__chev" viewBox="0 0 20 20" fill="none" stroke="currentColor" stroke-width="2" aria-hidden="true"><path d="M4 7l6 6 6-6" stroke-linecap="round" stroke-linejoin="round"></path></svg></summary><div class="faq__a"><p>We pick the CRM that fits you and explain why on the call.</p></div></details>
  </div>
</section>

<!-- 9. Final CTA: image banner -->
<section class="fs-cta" aria-labelledby="fs-cta-title">
  <div class="container">
    <h2 id="fs-cta-title">Get your leads followed up this month.</h2>
    <div class="fs-cta__actions">
      <a class="btn btn--primary" href="/book/">Book your free setup call</a>
      <a class="fs-cta__link" href="mailto:hello@trustedtechleader.com">or email hello@trustedtechleader.com</a>
    </div>
  </div>
</section>
</main>
<?php
get_footer();
