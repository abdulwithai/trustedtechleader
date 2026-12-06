import type { Metadata } from 'next';
import PageShell from '@/components/PageShell';
import { Section } from '@/components/Container';
import { OG_IMAGE, SITE } from '@/lib/site';
import { jsonLdHtml, pageSchema } from '@/lib/structured-data';
import '@/styles/misc.css';

const title = 'Privacy Policy';
const description =
  'How we collect, use and share information from site visitors, people who email us or use our contact form, anyone who books a call, and your cookie choices.';

const privacyJsonLd = pageSchema({ type: 'WebPage', path: '/privacy/', title, description });

export const metadata: Metadata = {
  title,
  description,
  alternates: { canonical: '/privacy/' },
  openGraph: { type: 'website', siteName: SITE.name, title: `${title} | ${SITE.name}`, description, url: '/privacy', images: [OG_IMAGE] },
};

const LAST_UPDATED = 'December 6, 2026';

type Block = { p: string } | { ul: string[] };
type LegalBlockGroup = { heading: string; blocks: Block[] };

const sections: LegalBlockGroup[] = [
  {
    heading: 'Who we are',
    blocks: [
      {
        p: `TrustedTechLeader (“we,” “us” or “our”) provides marketing and business systems for small businesses in the United States. We create social media content, run paid ads, provide search and AI visibility work, set up CRM systems and build lead follow-up automations. This policy explains what information we collect when you visit ${SITE.url}, email us, use our contact form or book a call, and how we use and share it.`,
      },
      { p: `Questions or requests about this policy? Email us at ${SITE.email}.` },
    ],
  },
  {
    heading: 'Information you give us',
    blocks: [
      { p: 'We collect the information you choose to give us. We only ask for what we need to reply to you and to provide our services.' },
      {
        ul: [
          'Email. If you email us, we receive your email address, your name if you include it, and the content of your message. We use it to reply and to talk about your business.',
          'Contact form. If you use the contact form on this site, we receive the details you enter, such as your name, email address, phone number, company and message. Phone number and company are optional. We use these details to reply to you. Your message is delivered to us through a private team messaging workspace (Slack).',
          'Booking a call. When you book a free 20-minute call, we collect your name, email address, company (optional), website (optional), the time you choose, your time zone and what you need help with. We use these details to prepare for the call and to show it to you in your local time. If you have not opted out of analytics, the booking request also includes the page you came from, the first page you landed on, the pages you viewed during your visit, any campaign tags in the link you followed and the name (not the value) of any ad click identifier in that link. We keep these with the booking and show them only to the site owner, to understand how visitors find the site. They are not included in your confirmation or in any email to you.',
          'Client information. When we set up systems for a client, such as a CRM, lead forms or follow-up messages, we handle the contact details of that client’s customers on the client’s behalf and under our agreement with the client.',
        ],
      },
      {
        p: `Booking details are stored in our booking system, or in Google Calendar when it is connected. We send a confirmation and, where available, a calendar invite to the email address you give us. Each confirmation includes a private link to reschedule or cancel your call, so please keep that link to yourself. Our booking system also posts a notification about each new booking to our private Slack workspace.`,
      },
      {
        p: 'Website chat. Messages you send through the chat on this site may be processed by Google’s Gemini API, under Google’s Gemini API terms, to generate automatic replies. We keep chat transcripts so we can follow up with you, and we delete them up to 180 days after a conversation is closed. Please do not share payment details, such as card or bank account numbers, in chat.',
      },
    ],
  },
  {
    heading: 'Information collected automatically',
    blocks: [
      {
        p: 'When you visit our website, our hosting provider and web server may automatically record standard technical information, such as your IP address, the pages you request and your browser type. This helps us keep the site secure and working. Our booking system also uses your IP address to limit repeated requests and to prevent abuse of the booking and contact forms.',
      },
      {
        p: 'We use Google Tag Manager and Google Analytics 4 to measure how the site is used, such as which pages are viewed and which links are clicked, including clicks on the booking link. When analytics is allowed (see Cookies below), Google receives information such as your IP address, device and browser details, the pages you view and the links you click, and processes it under Google’s terms. Advertising consent on this site is set to denied.',
      },
    ],
  },
  {
    heading: 'How we use information',
    blocks: [
      { p: 'We use the information we collect to:' },
      {
        ul: [
          'Reply to your emails and contact form messages.',
          'Schedule, prepare for and follow up on the calls you book.',
          'Begin and run the services you agree to.',
          'Operate, secure and measure this website.',
          'Meet our legal obligations and protect our rights.',
        ],
      },
      { p: 'We do not sell your personal information.' },
    ],
  },
  {
    heading: 'Cookies',
    blocks: [
      {
        p: 'Cookies are small files that a website stores in your browser. Analytics cookies are set by Google Analytics, and their names typically begin with _ga. We show a consent banner to visitors who appear to be in the European Economic Area, the United Kingdom or Switzerland, and analytics cookies are set for them only after they click Accept.',
      },
      {
        p: 'For visitors in other regions, analytics is on by default. You can turn it off at any time with “Your privacy choices” in the site footer. Turning analytics off stops new analytics cookies from being set. Cookies that were already set remain until they expire or you delete them in your browser. Google may still receive limited, cookieless measurement signals under Google Consent Mode.',
      },
      {
        p: 'Your choice is saved in your browser’s local storage under the key ttl_consent. Clearing site data in your browser resets it. Your choice applies to the browser and device you use. If you have not opted out of analytics, the site also keeps a short record in your browser’s session storage (key ttl_attr) of the page you came from, the pages you view during the visit and any campaign tags in the link you followed. It stays in your browser, is removed when you close the tab, and is sent to us only if you book a call.',
      },
      {
        p: 'Global Privacy Control. Our site reads the Global Privacy Control (GPC) signal sent by your browser. If the signal is on and you have not made a choice on this site, we treat it as an opt-out of analytics. If you later make a choice on this site, your choice applies. We do not currently respond to the Do Not Track browser setting.',
      },
    ],
  },
  {
    heading: 'How we share information',
    blocks: [
      { p: 'We share information only as described here:' },
      {
        ul: [
          'Service providers. We share information with service providers that help us run this website and our business. They may process information only to provide their services to us. They include our hosting provider, our email provider, Google (Tag Manager, Google Analytics 4 and, when connected, Google Calendar and Google Meet), Resend (booking confirmation and reminder emails) and Slack (notifications to our private workspace). Each provider handles information under its own terms.',
          'Legal reasons. We may disclose information if the law or a valid legal process requires it, or when we believe disclosure is needed to protect our rights, our clients or the safety of others.',
          'Business transfers. If we are involved in a merger, acquisition, sale of assets or similar transaction, information may transfer as part of that transaction. We will let you know if this happens and your information is affected.',
        ],
      },
      {
        p: 'Our service providers may process information in the United States and elsewhere.',
      },
      {
        p: 'Advertising. We do not sell your personal information. Advertising consent on this site is set to denied, and we do not use information from this site to show you targeted advertising. Analytics tools on this site may be treated as sharing under some state laws, so you can opt out as described in Your choices and Your state privacy rights.',
      },
    ],
  },
  {
    heading: 'How long we keep information',
    blocks: [
      {
        p: 'We keep personal information for as long as needed to reply to you, schedule and prepare calls, provide the services you agree to, keep records we are required to keep and resolve disputes. When information is no longer needed for these purposes, we delete it or remove the details that identify you. You can ask us to delete your information sooner, as described in Your choices.',
      },
    ],
  },
  {
    heading: 'Your choices',
    blocks: [
      {
        p: `You can ask us to access, correct or delete the personal information we hold about you by emailing ${SITE.email}. We will verify your identity before we act on a request, and we will respond within the time the law requires where it applies.`,
      },
      {
        p: 'To opt out of analytics, use “Your privacy choices” in the site footer or turn on Global Privacy Control in your browser. Opting out does not affect your access to any part of the site.',
      },
    ],
  },
  {
    heading: 'Your state privacy rights',
    blocks: [
      {
        p: 'Depending on where you live, state privacy laws may give you some or all of the following rights. These include the California Consumer Privacy Act, as amended by the California Privacy Rights Act, and similar laws in states such as Colorado, Connecticut, Texas and Virginia.',
      },
      {
        ul: [
          'Know and access the personal information we hold about you, including the categories of information and their sources.',
          'Correct inaccurate personal information.',
          'Delete personal information we have collected from you.',
          'Obtain a copy of your personal information in a portable format.',
          'Opt out of the sale of personal information, of sharing for cross-context behavioral advertising and of targeted advertising. See Your choices for how to opt out of analytics.',
          'Not receive discriminatory treatment for exercising these rights.',
        ],
      },
      {
        p: `To make a request, email ${SITE.email} with “Privacy request” in the subject line and tell us which right you want to use. We may need to confirm your identity and, for some requests, your state of residence before we act. You may use an authorized agent to make a request for you. We may ask the agent for written proof of permission and verify your identity directly.`,
      },
      {
        p: `If we decline your request, you can appeal by emailing ${SITE.email} with “Privacy appeal” in the subject line. If the appeal is denied, you can contact the attorney general of your state of residence.`,
      },
    ],
  },
  {
    heading: 'Children',
    blocks: [
      {
        p: 'Our services are for businesses and adults. Our website is not directed to children, and we do not knowingly collect personal information from children under 13. If you believe a child has given us personal information, email us and we will delete it.',
      },
    ],
  },
  {
    heading: 'Third-party links',
    blocks: [
      {
        p: 'Our website and emails may link to third-party sites, such as Google, Meta or Slack. Those sites have their own privacy practices, and we are not responsible for them. Please review their policies before you share information with them.',
      },
    ],
  },
  {
    heading: 'Security',
    blocks: [
      {
        p: 'We use reasonable safeguards, including HTTPS and access limited to the people and tools that need it. No internet transmission or electronic storage is completely secure, so we cannot guarantee absolute security. If you think your information has been compromised, please email us as soon as possible.',
      },
    ],
  },
  {
    heading: 'Changes to this policy',
    blocks: [
      {
        p: 'We may update this policy from time to time. When we do, we will change the “Last updated” date at the top of this page. If a change is significant, we will make that clear on this site or, where we have your email address, tell you by email.',
      },
    ],
  },
  {
    heading: 'Contact us',
    blocks: [{ p: `Questions about this policy? Email us at ${SITE.email}.` }],
  },
];

function slug(s: string) {
  return `legal-${s.toLowerCase().replace(/[^a-z0-9]+/g, '-')}`;
}

export default function PrivacyPage() {
  return (
    <PageShell>
      <script type="application/ld+json" dangerouslySetInnerHTML={jsonLdHtml(privacyJsonLd)} />
      <Section>
        <div className="legal-head">
          <p className="eyebrow">Legal</p>
          <h1>Privacy Policy</h1>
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
