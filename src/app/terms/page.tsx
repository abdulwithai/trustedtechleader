import type { Metadata } from 'next';
import PageShell from '@/components/PageShell';
import { Section } from '@/components/Container';
import { OG_IMAGE, SITE } from '@/lib/site';
import { jsonLdHtml, pageSchema } from '@/lib/structured-data';
import '@/styles/misc.css';

const title = 'Terms of Service';
const description =
  'Terms for our marketing and business-systems services and this website: scope, fees, cancellation, your responsibilities, account ownership and liability.';

const termsJsonLd = pageSchema({ type: 'WebPage', path: '/terms/', title, description });

export const metadata: Metadata = {
  title,
  description,
  alternates: { canonical: '/terms/' },
  openGraph: { type: 'website', siteName: SITE.name, title: `${title} | ${SITE.name}`, description, url: '/terms', images: [OG_IMAGE] },
};

const LAST_UPDATED = 'December 2, 2026';

type Block = { p: string } | { ul: string[] };
type LegalBlockGroup = { heading: string; blocks: Block[] };

const sections: LegalBlockGroup[] = [
  {
    heading: 'Agreement',
    blocks: [
      {
        p: `These Terms of Service (“Terms”) are an agreement between you and TrustedTechLeader (“we,” “us” or “our”). They apply when you use ${SITE.url} (the “site”), book a call or sign up for any of our services. If you use our services for a business, “you” means that business. By doing any of these things, you agree to these Terms. If you do not agree, please do not use the site or our services.`,
      },
    ],
  },
  {
    heading: 'Our services',
    blocks: [
      {
        p: 'We provide done-for-you marketing and business-systems services for small businesses in the United States. Depending on the engagement, these may include social media content and short videos, Meta and Google Search ads, website design and build, search engine optimization (SEO), generative engine optimization (GEO) and answer engine optimization (AEO), Google Business Profile management, CRM setup and management, lead follow-up automations and AI systems. Each plan or project is described on our services pages.',
      },
      {
        p: 'Our services are offered as monthly plans, which run month to month, or as one-off projects with a defined scope. Every engagement is quoted in writing after a free 20-minute call. The written proposal or quote sets out the scope, fees, timeline and payment terms for that engagement. If a signed proposal conflicts with these Terms on scope or fees, the signed proposal controls.',
      },
      {
        p: 'We perform the services with reasonable care and skill.',
      },
    ],
  },
  {
    heading: 'Fees and billing',
    blocks: [
      {
        p: 'Monthly plans are billed monthly in advance. One-off projects are billed as set out in your written quote. Invoices are payable on the terms stated in your proposal or quote. We do not start work until you approve the proposal or quote.',
      },
      {
        p: 'Ad spend, software and platform fees are not part of our fee. You pay ad spend (such as spend on Meta or Google Search), software fees (such as CRM, texting and automation tools) and similar platform fees directly to each provider.',
      },
      {
        p: 'Monthly fees may change for future months with at least 30 days’ written notice, as set out in your proposal. If a payment fails or is overdue, we may pause work until it is resolved. Any refund terms are set out in your written proposal or quote.',
      },
    ],
  },
  {
    heading: 'Your responsibilities',
    blocks: [
      {
        ul: [
          'Give us accurate and complete information about your business, customers, brand and goals, and tell us when it changes.',
          'Review and approve content, messages and ads before they go live, and tell us promptly if something should change.',
          'Make sure the messages you send to customers follow the laws and rules that apply to your business, including consent, opt-out requests and carrier registration for business texting.',
          'Make sure you have the rights to any logos, photos, videos and other materials you give us.',
          'Keep the logins to your accounts secure, and tell us promptly if you think they have been compromised.',
          'Respond to reasonable requests for access, information and approvals so we can meet the timeline in your proposal.',
        ],
      },
    ],
  },
  {
    heading: 'Your accounts and data',
    blocks: [
      {
        p: 'The accounts we set up or use for you, such as your CRM, texting, email, forms, social media, Google Business Profile and ad accounts, stay in your name, and you own them along with your customer data. You give us access to these accounts only to provide the services. We keep ownership of our templates, tools and processes. You receive a written how-to for the systems we set up.',
      },
    ],
  },
  {
    heading: 'Third-party platforms',
    blocks: [
      {
        p: 'Our services rely on platforms we do not own, such as Meta (Facebook and Instagram), Google, GoHighLevel and HubSpot. Each platform has its own terms and policies. Platforms may change their rules, restrict features, or suspend or remove an account, post or ad without notice. We are not responsible for a platform’s decisions, outages or changes, and we will tell you when we learn of one that affects your services.',
      },
    ],
  },
  {
    heading: 'No guarantee of results',
    blocks: [
      {
        p: 'We do not guarantee specific results. We cannot promise search rankings, mentions or recommendations in AI assistants, leads, bookings, sales, revenue, reviews or ad performance. Results depend on many factors outside our control, including your market, budget, offer and pricing, and the rules and algorithms of the platforms. Examples and case studies on our site describe past work and are not a promise of what you will achieve.',
      },
    ],
  },
  {
    heading: 'Intellectual property',
    blocks: [
      {
        p: 'Once you have paid for a deliverable, you own the final content we create for you, such as posts, captions, videos, graphics, ad copy and web pages, for use in your business. We keep ownership of our templates, tools, processes and any materials we had before your engagement began.',
      },
      {
        p: 'You keep ownership of your logos, photos, brand assets, customer data and other materials you give us. You allow us to use them only to provide the services. Third-party software and platforms remain subject to their own licenses and terms.',
      },
    ],
  },
  {
    heading: 'Confidentiality',
    blocks: [
      {
        p: 'We keep your non-public business information confidential, including sales data, customer lists, account details and strategy documents. We use it only to provide the services. We share it only with service providers who help us deliver the services and are bound to keep it confidential, or when the law requires. This does not apply to information that is public or that we already knew without a duty of confidentiality.',
      },
    ],
  },
  {
    heading: 'Website and booking',
    blocks: [
      {
        p: 'The content on our website is for general information. You may view it, share links to it and use it for personal and business reference. You may not copy, resell or modify it without our written permission. You agree not to misuse the site, including by interfering with its operation, attempting to access areas you are not authorized to use, or using automated tools to scrape or overload it.',
      },
      {
        p: 'A booked call is not a contract for services. Services begin only after you approve a written proposal or quote. You can reschedule or cancel a booked call using the “Manage your booking” link you receive when you book.',
      },
    ],
  },
  {
    heading: 'Disclaimers',
    blocks: [
      {
        p: 'The website is provided “as is” and “as available.” Except as stated in a written proposal or quote, and to the fullest extent permitted by law, we disclaim all implied warranties, including implied warranties of merchantability, fitness for a particular purpose and non-infringement.',
      },
    ],
  },
  {
    heading: 'Limitation of liability',
    blocks: [
      {
        p: 'To the fullest extent permitted by law, we will not be liable for any indirect, incidental, special, consequential or punitive damages, or for lost profits, revenue or data, arising from your use of the site or our services.',
      },
      {
        p: 'Our total liability for any claim relating to these Terms or our services will not exceed the fees you paid us for the services in the three months before the claim arose. This section does not limit any liability that cannot be limited under applicable law.',
      },
    ],
  },
  {
    heading: 'Indemnity',
    blocks: [
      {
        p: 'You agree to defend and reimburse us for third-party claims that arise from material you supply to us, from messages or offers you ask us to publish or send, or from your breach of these Terms, except to the extent a claim is caused by our negligence or misconduct.',
      },
    ],
  },
  {
    heading: 'Termination',
    blocks: [
      {
        p: 'Monthly plans run month to month and do not require a long-term contract. Either of us may cancel a monthly plan with 30 days’ written notice. One-off projects end when the work described in the written quote is complete, or as the quote states. We may suspend or end access to the site if you misuse it or violate these Terms.',
      },
      {
        p: 'Sections on account ownership, intellectual property, fees already owed, disclaimers, confidentiality and limitation of liability survive termination.',
      },
    ],
  },
  {
    heading: 'Dispute resolution',
    blocks: [
      {
        p: `If you have a concern or dispute, please contact us first at ${SITE.email}. We will try in good faith to resolve it informally before either of us starts a formal proceeding.`,
      },
    ],
  },
  {
    heading: 'Changes to these Terms',
    blocks: [
      {
        p: 'We may update these Terms from time to time. When we do, we will change the “Last updated” date at the top of this page. Continued use of the site or our services after a change means you accept the updated Terms.',
      },
    ],
  },
  {
    heading: 'General terms',
    blocks: [
      {
        p: 'These Terms, together with any signed proposal or quote for an engagement, are the entire agreement between you and us about the site and our services, and they replace earlier discussions on those subjects. If any part of these Terms is found to be unenforceable, the rest remains in effect. Our failure to enforce a right is not a waiver of that right.',
      },
    ],
  },
  {
    heading: 'Contact',
    blocks: [{ p: `Questions about these Terms? Email us at ${SITE.email}.` }],
  },
];

function slug(s: string) {
  return `legal-${s.toLowerCase().replace(/[^a-z0-9]+/g, '-')}`;
}

export default function TermsPage() {
  return (
    <PageShell>
      <script type="application/ld+json" dangerouslySetInnerHTML={jsonLdHtml(termsJsonLd)} />
      <Section>
        <div className="legal-head">
          <p className="eyebrow">Legal</p>
          <h1>Terms of Service</h1>
          <p className="muted small">Last updated: {LAST_UPDATED}</p>
        </div>

        <div className="legal-layout">
          <nav className="legal-index" aria-label="On this page">
            <ul>
              {sections.map((s) => (
                <li key={s.heading}>
                  <a href={`#${slug(s.heading)}`}>{s.heading}</a>
                </li>
              ))}
            </ul>
          </nav>
          <div className="legal-body" data-reveal-off="">
            {sections.map((s) => (
              <section key={s.heading} aria-labelledby={slug(s.heading)} className="legal-section">
                <h2 id={slug(s.heading)}>{s.heading}</h2>
                {s.blocks.map((b, i) =>
                  'p' in b ? (
                    <p key={i}>{b.p}</p>
                  ) : (
                    <ul key={i}>
                      {b.ul.map((item) => (
                        <li key={item}>{item}</li>
                      ))}
                    </ul>
                  ),
                )}
              </section>
            ))}
          </div>
        </div>
      </Section>
    </PageShell>
  );
}
