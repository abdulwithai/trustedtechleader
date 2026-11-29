import Link from 'next/link';
import type { Metadata } from 'next';
import PageShell from '@/components/PageShell';
import '@/styles/case-studies.css';
import { SITE } from '@/lib/site';

export const metadata: Metadata = {
  "title": {
    "absolute": "Spa Fleet: WooCommerce and SEO | TrustedTechLeader"
  },
  "description": "A mobile sauna rental site on WordPress and WooCommerce: night-based booking packages, delivery pricing, a Yoast baseline and an SEO audit.",
  "alternates": {
    "canonical": "/case-studies/spa-fleet-rental-wordpress-woocommerce-seo/"
  },
  "openGraph": {
    "type": "article",
    "siteName": "TrustedTechLeader",
    "title": "Spa Fleet: WooCommerce and SEO | TrustedTechLeader",
    "description": "A mobile sauna rental site on WordPress and WooCommerce: night-based booking packages, delivery pricing, a Yoast baseline and an SEO audit.",
    "url": "https://trustedtechleader.com/case-studies/spa-fleet-rental-wordpress-woocommerce-seo/",
    "locale": "en_US",
    "images": [
      {
        "url": "https://trustedtechleader.com/assets/img/og-default.png",
        "width": 1200,
        "height": 630,
        "alt": "TrustedTechLeader"
      }
    ]
  },
  "twitter": {
    "card": "summary_large_image",
    "title": "Spa Fleet: WooCommerce and SEO | TrustedTechLeader",
    "description": "A mobile sauna rental site on WordPress and WooCommerce: night-based booking packages, delivery pricing, a Yoast baseline and an SEO audit.",
    "images": [
      {
        "url": "https://trustedtechleader.com/assets/img/og-default.png",
        "alt": "TrustedTechLeader"
      }
    ]
  }
};

export default function Page() {
  return (
    <PageShell className="cs-page">
      <script type="application/ld+json" dangerouslySetInnerHTML={{ __html: "{\"@context\":\"https://schema.org\",\"@type\":\"Article\",\"headline\":\"Spa Fleet: WordPress, WooCommerce and technical SEO for a mobile sauna rental business\",\"description\":\"A mobile sauna rental site on WordPress and WooCommerce: night-based booking packages, delivery pricing, a Yoast baseline and an SEO audit.\",\"datePublished\":\"2026-10-25\",\"dateModified\":\"2026-11-29\",\"image\":\"https://trustedtechleader.com/case-studies/spa-fleet-rental-wordpress-woocommerce-seo/home.jpg\",\"articleSection\":\"WordPress sites\",\"url\":\"https://trustedtechleader.com/case-studies/spa-fleet-rental-wordpress-woocommerce-seo/\",\"mainEntityOfPage\":\"https://trustedtechleader.com/case-studies/spa-fleet-rental-wordpress-woocommerce-seo/\",\"author\":{\"@type\":\"Person\",\"@id\":\"https://trustedtechleader.com/about/#person\",\"name\":\"Abdul Rahman\",\"url\":\"https://trustedtechleader.com/about/\"},\"publisher\":{\"@type\":\"Organization\",\"@id\":\"https://trustedtechleader.com/#organization\",\"name\":\"TrustedTechLeader\",\"url\":\"https://trustedtechleader.com\"}}" }} />
      <script type="application/ld+json" dangerouslySetInnerHTML={{ __html: "{\"@context\":\"https://schema.org\",\"@type\":\"BreadcrumbList\",\"itemListElement\":[{\"@type\":\"ListItem\",\"position\":1,\"name\":\"Home\",\"item\":\"https://trustedtechleader.com/\"},{\"@type\":\"ListItem\",\"position\":2,\"name\":\"Past builds\",\"item\":\"https://trustedtechleader.com/case-studies/\"},{\"@type\":\"ListItem\",\"position\":3,\"name\":\"Spa Fleet: WordPress, WooCommerce and technical SEO for a mobile sauna rental business\",\"item\":\"https://trustedtechleader.com/case-studies/spa-fleet-rental-wordpress-woocommerce-seo/\"}]}" }} />
      <nav className="container cs-crumbs" aria-label="Breadcrumb">
      <ol>
      <li><Link href="/">Home</Link></li>
      <li><Link href="/case-studies/">Past builds</Link></li>
      <li><span aria-current="page">Spa Fleet: WordPress, WooCommerce and technical SEO for a mobile sauna rental business</span></li>
      </ol>
      </nav>
      <section className="container cs-hero" aria-labelledby="cs-title">
      <p className="eyebrow cs-cat" data-category="wordpress-sites">Past build · WordPress sites</p>
      <h1 id="cs-title" className="h1-md">Spa Fleet: WordPress, WooCommerce and technical SEO for a mobile sauna rental business</h1>
      <p className="lead">A mobile sauna rental site on WordPress and WooCommerce: night-based booking packages, delivery pricing, a Yoast baseline and an SEO audit.</p>
      <dl className="cs-meta">
      <div><dt>Sector</dt><dd>Mobile sauna rental, bookings and events</dd></div>
      <div><dt>Category</dt><dd>WordPress sites</dd></div>
      <div><dt>Scope</dt><dd>One live WordPress site, <a href="https://spafleetrental.com/" rel="noopener" target="_blank">spafleetrental.com</a>, reviewed from public pages in October 2026</dd></div>
      </dl>
      </section>
      <section className="container cs-glance" aria-labelledby="glance-title">
      <h2 id="glance-title" className="cs-glance__title">At a glance</h2>
      <dl className="grid grid-hairline">
      <div className="cell"><dt>Who it's for</dt><dd>A small rental business that delivers a mobile sauna to customer addresses and events in the states the site names (New York, New Jersey and Connecticut, with Pennsylvania, Massachusetts and Vermont added on some pages), and takes bookings online.</dd></div>
      <div className="cell"><dt>Core stack</dt><dd>WordPress 7.1.3, WooCommerce 11.2.1, Yoast SEO 28.7, Divi Builder 4.27.9, the ova-brw booking plugin 2.0.5, Stripe gateway</dd></div>
      <div className="cell cs-glance__uvp"><dt>What sets it apart</dt><dd>Hotel-style booking: a package per night count, an availability calendar, and a cart that works out the delivery fee from the customer's state, city and zip code.</dd></div>
      <div className="cell"><dt>On this page</dt><dd>
      <ul className="cs-toc">
      <li><a href="#challenge">Challenge</a></li>
      <li><a href="#solution">What is built</a></li>
      <li><a href="#features">Key pages and structure</a></li>
      <li><a href="#architecture">Technical SEO baseline</a></li>
      <li><a href="#implementation">Audit findings</a></li>
      <li><a href="#stack">Technology stack</a></li>
      <li><a href="#value">Business value</a></li>
      </ul>
      </dd></div>
      </dl>
      </section>
      <section className="container cs-showcase" aria-labelledby="show-title">
      <div className="cs-showcase__head">
      <h2 id="show-title">The live site</h2>
      <p>The homepage and the pricing and availability page, captured in October 2026. Each opens the live page.</p>
      </div>
      <div className="cs-shots cs-shots--inner">
      <figure className="cs-shot">
      <a className="cs-shot__link" href="https://spafleetrental.com/" rel="noopener" target="_blank">
      <div className="cs-screen__bar"><i></i><i></i><i></i><span>spafleetrental.com</span></div>
      <img src="/case-studies/spa-fleet-rental-wordpress-woocommerce-seo/home.jpg" width="1440" height="900" loading="lazy" alt="Spa Fleet homepage as captured in October 2026: a large hero photo with a logo on each side of the header." />
      </a>
      <figcaption><b><a href="https://spafleetrental.com/" rel="noopener" target="_blank">Spa Fleet: homepage</a></b> A header with the Spa Fleet name, a logo on each side and a menu (Home, About, Book, Cart, Event Rentals, Gift Certificates, News &amp; Offers), above a large hero photo of a mobile sauna at dusk.</figcaption>
      </figure>
      <figure className="cs-shot">
      <a className="cs-shot__link" href="https://spafleetrental.com/pricing-availability/" rel="noopener" target="_blank">
      <div className="cs-screen__bar"><i></i><i></i><i></i><span>spafleetrental.com/pricing-availability/</span></div>
      <img src="/case-studies/spa-fleet-rental-wordpress-woocommerce-seo/inner.jpg" width="1440" height="900" loading="lazy" alt="Spa Fleet pricing and availability page as captured in October 2026: plain text on how nightly bookings, pricing, delivery fees and full-service rentals work." />
      </a>
      <figcaption><b><a href="https://spafleetrental.com/pricing-availability/" rel="noopener" target="_blank">Spa Fleet: pricing and availability</a></b> A text page that explains night-based bookings, pricing, delivery fees and times, and full-service rentals.</figcaption>
      </figure>
      </div>
      </section>
      <section className="section cs-section" aria-label="Challenge and solution">
      <div className="container">
      <div className="grid grid-split cs-row" id="challenge">
      <div className="cs-sec-head"><span className="cs-index" aria-hidden="true">01</span><h2>The challenge</h2></div>
      <div className="cs-prose">
      <p>Spa Fleet rents out a physical product that travels. A customer needs to see what the sauna is, pick dates, learn what delivery to their address costs, and pay, all without calling. The same business also takes event bookings with an attendant, and sells gift certificates, which do not fit a normal checkout.</p>
      <p>The business also names several states under one small brand. The site has to say where it works, keep prices clear, and give search engines a clean set of pages to read.</p>
      </div>
      </div>
      <div className="grid grid-split cs-row" id="solution">
      <div className="cs-sec-head"><span className="cs-index" aria-hidden="true">02</span><h2>What is built</h2></div>
      <div className="cs-prose">
      <p>The site runs on WordPress with WooCommerce. A booking page lists the Cloudberry mobile sauna as nine night packages, from 1 to 56 nights, each with an extra-nights selector and a Check Availability button. The cart prices delivery from the state, city and zip code, and the pricing page notes that New York deliveries carry 8% sales tax.</p>
      <p>Event rentals, gift certificates, a news page for offers, a Q and A page and a downloadable rental agreement sit around the booking flow. Yoast SEO writes titles, canonicals (tags that tell search engines which address is the main one), Open Graph tags (tags that control how a link previews when shared), schema (structured data that describes the page to search engines) and the XML sitemaps.</p>
      </div>
      </div>
      </div>
      </section>
      <section className="cs-section" id="features" aria-labelledby="features-title">
      <div className="container">
      <div className="cs-features-head">
      <div className="cs-sec-head"><span className="cs-index" aria-hidden="true">03</span><h2 id="features-title">Key pages and structure</h2></div>
      <p className="body-sm">Counts come from the site's own XML sitemaps and page source, October 2026.</p>
      </div>
      <ul className="grid grid-hairline cs-features"><li className="cell cs-feature"><span className="cs-feature__n">01</span><h3>Booking and pricing</h3><p>The <a href="https://spafleetrental.com/book/" rel="noopener" target="_blank">book page</a> shows nine packages (1, 7, 14, 21, 28, 35, 42, 49 and 56 nights) with an availability check on each. The <a href="https://spafleetrental.com/pricing-availability/" rel="noopener" target="_blank">pricing page</a> explains the nightly model: delivery by 5 p.m. on the first day, pickup by noon the day after the last night.</p><p className="body-sm">Pattern: one booking page, one pricing page, one cart.</p></li><li className="cell cs-feature"><span className="cs-feature__n">02</span><h3>Products and add-ons</h3><p>The product sitemap lists 8 URLs: the Cloudberry Mobile Sauna, a cold dunk tank, a single and a set of two cold dunk sit tubs, rental towels and a birch whisk, plus two entries that look like leftovers (<code>/product/test-2/</code> and <code>/sauna-culture-2/</code>). A separate <code>mobile-sauna</code> content type lists 2 URLs.</p><p className="body-sm">Pattern: <code>/product/cold-dunk-tank/</code>.</p></li><li className="cell cs-feature"><span className="cs-feature__n">03</span><h3>Event rentals and gift certificates</h3><p>The event page sets out the terms for larger events: an attendant at $50 per sauna run-time hour, room and board or a $200 per night per diem, and an optional insurance listing fee. The gift certificate page is a form with a sum question and a cheque or PayPal choice.</p><p className="body-sm">Both pages end with a contact form or an email address.</p></li><li className="cell cs-feature"><span className="cs-feature__n">04</span><h3>Questions and news</h3><p>The Q and A page has 8 questions headed &quot;Q:&quot; on use, cost, rental terms, cancellation, fire safety and delivery site needs, with a user manual and rental agreement to download. The news page holds a summer offer dated 11 August 2026.</p></li><li className="cell cs-feature"><span className="cs-feature__n">05</span><h3>Supporting pages</h3><p>About (the Cloudberry features), contact form, privacy policy, a rental agreement page, gallery, press room and sauna culture pages. The page sitemap holds 20 URLs, including <code>/checkout/</code>, <code>/checkout-test-2/</code> and <code>/sauna-culture-old/</code>.</p><p className="body-sm">Contact: an info@ email address; no phone number or street address was found.</p></li></ul>
      </div>
      </section>
      <section className="band-dark cs-arch-band" id="architecture" aria-labelledby="arch-title">
      <div className="container">
      <div className="cs-arch-head">
      <div className="cs-sec-head"><span className="cs-index" aria-hidden="true">04</span><h2 id="arch-title">Technical SEO baseline</h2></div>
      <p>What is in place on spafleetrental.com, read from the page source, robots.txt (the file that tells search engines which areas to skip), sitemaps and response headers.</p>
      </div>
      <figure className="cs-arch">
      <div className="cs-arch__scroll">
      <ol className="cs-flow" aria-label="5-stage flow: Booking and product pages, Yoast metadata and schema, Sitemaps and robots, Cart and checkout, Delivery and payment">
      <li className="cs-node"><span className="cs-node__n" aria-hidden="true"></span><span className="cs-node__label">Booking and product pages</span><span className="cs-node__sub">/book/, /product/, /pricing-availability/</span></li>
      <li className="cs-node cs-node--accent"><span className="cs-node__n" aria-hidden="true"></span><span className="cs-node__label">Yoast SEO 28.7</span><span className="cs-node__sub">title, canonical, Open Graph, schema</span></li>
      <li className="cs-node"><span className="cs-node__n" aria-hidden="true"></span><span className="cs-node__label">Sitemaps and robots.txt</span><span className="cs-node__sub">14 child sitemaps, 7 blocked bots</span></li>
      <li className="cs-node"><span className="cs-node__n" aria-hidden="true"></span><span className="cs-node__label">Cart and checkout</span><span className="cs-node__sub">/cart/ with /checkout/ canonical to it</span></li>
      <li className="cs-node"><span className="cs-node__n" aria-hidden="true"></span><span className="cs-node__label">Delivery and payment</span><span className="cs-node__sub">state, city, zip fee; Stripe gateway</span></li>
      </ol>
      </div>
      <figcaption>Booking and product pages feed Yoast, which writes the metadata, schema and sitemaps. Visitors then move through the cart, where delivery is priced and payment is taken.</figcaption>
      <ul className="cs-flow-notes" aria-label="Notes on the baseline">
      <li>Every public page checked has a canonical tag and Open Graph tags. The schema is a Yoast graph of WebPage, WebSite (with a search action) and BreadcrumbList. No Product, Offer, Organization, LocalBusiness or FAQPage markup was found on the pages checked, including one product page.</li>
      <li>robots.txt blocks seven crawlers outright (Baiduspider, AhrefsBot, MJ12bot, BLEXBot, DotBot, SemrushBot, YandexBot), allows everything else, and names one sitemap file under <code>/wp-content/uploads/</code>. The Yoast index at <code>/sitemap_index.xml</code> lists 10 post sitemaps plus page, product, mobile-sauna and product category sitemaps.</li>
      <li>No robots meta tag (a tag that tells search engines whether to index a page) was found on any page checked, so the cart and checkout can be indexed; <code>/checkout/</code> shows the cart and points its canonical to <code>/cart/</code>. An unknown URL returns a real 404, and the REST API at <code>/wp-json/</code> is open.</li>
      </ul>
      </figure>
      </div>
      </section>
      <section className="cs-section" id="implementation" aria-labelledby="impl-title">
      <div className="container grid grid-split">
      <div className="cs-sec-head"><span className="cs-index" aria-hidden="true">05</span><h2 id="impl-title">Audit findings</h2><p className="body-sm">Where the site still has room to improve.</p></div>
      <ol className="cs-notes">
      <li><div><h3>Several H1 headings on one page</h3><p>The site title in the header is an H1 (the main page heading that search engines read) on every page, so each page has that H1 before its own heading. The homepage has four H1 elements, one of them empty, and two more read &quot;Have A Look At Our&quot; and &quot;Video!&quot;. The book page has ten H1s, one for each package, and the news page has only the site title H1. Using H2 or H3 (second- or third-level headings) for package and offer titles is commonly recommended.</p></div></li>
      <li><div><h3>Titles and descriptions</h3><p>The homepage title says &quot;Mobile Spa &amp; Sauna Rental&quot; while the visible brand says &quot;Mobile sauna rental&quot;. The about page title does not include the brand name. The cart, event rentals, gift certificates and news pages have an empty meta description, and the FAQ description has a typo (&quot;Frequental&quot;). Service-area text differs between pages: the book and about titles name NY, NJ and CT, the pricing title adds PA, MA and VT, and the privacy page description names only CT, MA, PA and VT.</p></div></li>
      <li><div><h3>Image alt text</h3><p>The homepage has 3 images, and two logos have no alt attribute while a third has an empty one. The about page has 10 images with no alt attribute, and the pricing, cart, event rentals, FAQ and privacy pages each have 2. Alt text is present on the book page's package image (&quot;Mobile Sauna Rental&quot;), so the fix is to add it to the rest.</p></div></li>
      <li><div><h3>Schema is thin for a rental business</h3><p>There is no Organization or LocalBusiness data, so no logo, contact point or service area is machine-readable. The product pages have no Product schema, and the homepage breadcrumb has one item. The booking packages are not marked up as offers.</p></div></li>
      <li><div><h3>Test and duplicate pages</h3><p>The sitemaps include <code>/checkout-test-2/</code> (titled &quot;Checkout_old&quot;), <code>/sauna-culture-old/</code>, <code>/sauna-culture-2/</code> and a product called &quot;Cloudberry Mobile Sauna 2&quot; at <code>/product/test-2/</code>. All return 200 and have their own canonical. The contact page answered a request sent with a generic browser user-agent string with a 403 error and a noindex tag (an instruction telling search engines to leave a page out of results). Headless Chrome rendered the form normally, so real visitors are not blocked, but a crawler that sends a similar user-agent string could be.</p></div></li>
      <li><div><h3>Local signals and analytics</h3><p>The service area is written in text, but no phone number, street address or map was found on the pages checked. No Google Analytics or Tag Manager ID appears in the page source. None of the homepage's three images is lazy loaded, while the about page lazy loads 7 of its 10.</p></div></li>
      <li><div><h3>Caching and freshness</h3><p>A product page is sent with <code>cache-control: no-store, no-cache</code> and an <code>x-cache-enabled: False</code> header. The newest news item is dated 11 August 2026, and the news page also carries cleaning and virus-safety text. PHP version could not be confirmed, as no header reports it.</p></div></li>
      </ol>
      </div>
      </section>
      <section className="cs-section" id="stack" aria-labelledby="stack-title">
      <div className="container grid grid-split">
      <div className="cs-sec-head"><span className="cs-index" aria-hidden="true">06</span><h2 id="stack-title">Technology stack</h2><p className="body-sm">Taken from the page source and response headers.</p></div>
      <dl className="cs-stack">
      <div><dt>Platform</dt><dd><ul className="cs-chips"><li className="chip">WordPress 7.1.3</li><li className="chip">WooCommerce 11.2.1</li><li className="chip">Make theme with a child theme</li><li className="chip">Divi Builder 4.27.9</li></ul></dd></div>
      <div><dt>SEO</dt><dd><ul className="cs-chips"><li className="chip">Yoast SEO 28.7</li><li className="chip">JSON-LD graph</li><li className="chip">XML sitemap index</li></ul></dd></div>
      <div><dt>Bookings and payments</dt><dd><ul className="cs-chips"><li className="chip">ova-brw 2.0.5 booking plugin</li><li className="chip">WooCommerce Stripe Gateway</li><li className="chip">Calendar sync plugin (vr-calendar-sync)</li><li className="chip">reCAPTCHA reference</li></ul></dd></div>
      <div><dt>Hosting</dt><dd><ul className="cs-chips"><li className="chip">nginx</li><li className="chip">No page cache on checked product page</li></ul></dd></div>
      </dl>
      </div>
      </section>
      <section className="section-sand cs-value-sec" id="value" aria-labelledby="value-title">
      <div className="container grid grid-split">
      <div className="cs-sec-head"><span className="cs-index" aria-hidden="true">07</span><h2 id="value-title">Business value</h2><p className="body-sm">What the setup enables. No ranking, traffic or booking numbers are claimed.</p></div>
      <ul className="cs-value">
      <li>Lets a customer check dates, see a quote and pay online, with delivery priced by address in the cart rather than by phone call.</li>
      <li>Covers the other ways people rent: events with an attendant, gift certificates and add-on tubs and towels.</li>
      <li>Answers common buyer questions in plain text on a Q and A page and a pricing page.</li>
      <li>Turns the audit above into a short fix list, starting with headings, schema, alt text, descriptions and test pages.</li>
      </ul>
      </div>
      </section>
      <nav className="container cs-pager" aria-labelledby="pager-title">
      <div className="cs-pager__head">
      <h2 id="pager-title">More past builds</h2>
      <Link href="/case-studies/">All past builds</Link>
      </div>
      <div className="cs-pager__grid">
      <Link className="cs-pager__link" href="/case-studies/california-civil-attorneys-service-page-seo/" rel="prev"><span className="cs-pager__dir">&larr; Previous</span><span className="cs-pager__title">California Civil Attorneys: service-page SEO for a civil litigation site</span></Link>
      <Link className="cs-pager__link cs-pager__link--next" href="/case-studies/sendit-shipping-comparison-wordpress-seo/" rel="next"><span className="cs-pager__dir">Next &rarr;</span><span className="cs-pager__title">Send it: WordPress, Elementor and technical SEO for a global shipping comparison site</span></Link>
      </div>
      </nav>
      <section className="cs-cta" aria-labelledby="cta-title">
      <div>
      <h2 id="cta-title">Want the same care on your marketing?</h2>
      <p className="body-sm">I put the same attention into your content, ads, CRM and automation. Tell me what you need on a 20-minute call.</p>
      </div>
      <a className="btn btn-dark btn-lg" href={SITE.bookHref} target="_blank" rel="noopener noreferrer">{SITE.bookLabel}<span className="visually-hidden"> (opens in a new tab)</span></a> 
      </section>
      <p className="container cs-footnote">Described from the live site; no ranking or traffic figures are claimed.</p>
    </PageShell>
  );
}
