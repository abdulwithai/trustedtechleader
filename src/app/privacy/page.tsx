import type { Metadata } from 'next';
import PageShell from '@/components/PageShell';
import { Section } from '@/components/Container';
import { OG_IMAGE, SITE } from '@/lib/site';

const title = 'Privacy Policy';
const description =
  'How I collect, use and keep information from visitors to this site, people who email me and anyone who books a call, including cookies and your choices.';

export const metadata: Metadata = {
  title,
  description,
  alternates: { canonical: '/privacy' },
  openGraph: { type: 'website', siteName: SITE.name, title: `${title} | ${SITE.name}`, description, url: '/privacy', images: [OG_IMAGE] },
};

const LAST_UPDATED = 'November 29, 2026';

type Block = { p: string } | { ul: string[] };
type LegalBlockGroup = { heading: string; blocks: Block[] };

const sections: LegalBlockGroup[] = [
  {
    heading: 'Who we are',
    blocks: [
      {
        p: `TrustedTechLeader is a founder-led business run by Abdul Rahman. We create social media content, run paid ads and set up CRM and automations for US small businesses. This policy explains what information we collect through ${SITE.url} and how we use it.`,
      },
      { p: `Questions about this policy? Email us at ${SITE.email}.` },
    ],
  },
  {
    heading: 'Information you give us',
    blocks: [
      { p: 'We collect only what we need to reply to you and to run our services.' },
      {
        ul: [
          'Email. If you email us, we receive your email address, your name if you include it, and whatever you write. We use it to reply and to talk about your business.',
          'Booking a call. When you book a 20-minute call on our website, we collect your name, email address, company, website, the time you choose and what you need help with. We use those details to prepare for the call. We also record the time zone you pick, so the call is shown to you in your local time. The booking is stored on our own booking server (and, if we connect it, in our Google Calendar), and a calendar invite with the link to join the call is sent to the email address you give. Your confirmation includes a private link to reschedule or cancel the call. Please keep that link to yourself. Confirmation and reminder emails are sent through Resend, and a booking notification is posted to our private Slack workspace. Your IP address is processed briefly to prevent abuse of the booking form, and it is not stored. We keep booking details for as long as needed to manage the business relationship. To have yours deleted sooner, email ' + SITE.email + '.',
        ],
      },
    ],
  },
  {
    heading: 'Information collected automatically',
    blocks: [
      {
        p: 'If you accept analytics cookies in the banner, we use Google Tag Manager and Google Analytics 4 to count visits and see which pages and buttons are used (for example clicks on the booking link). Google receives data such as your IP address, device and browser details, the pages you view and the links you click. If you decline, analytics cookies are not set; Google Analytics may still receive limited, cookieless signals through Google Consent Mode. Our web server may also keep basic access logs, such as the IP address, pages requested and browser type, which help us keep the site secure and working.',
      },
    ],
  },
  {
    heading: 'How we use information',
    blocks: [
      {
        p: 'We use the information you give us to reply to your messages, schedule and prepare calls, begin and run the services you agree to, and keep this website working. We do not sell your personal information.',
      },
    ],
  },
  {
    heading: 'Cookies',
    blocks: [
      {
        p: 'Analytics cookies (such as _ga and _ga_*) are set by Google Analytics only after you click Accept. We store your choice in your browser’s local storage under the key ttl_consent. You can change your mind at any time with the “Cookie settings” link in the site footer, or by deleting site data in your browser.',
      },
    ],
  },
  {
    heading: 'Third parties we work with',
    blocks: [
      {
        p: 'We share information only with the service providers needed to run this website and our services. Each one handles data under its own terms:',
      },
      {
        ul: [
          'Contabo: hosts this website on a server we run, in an EU data center.',
          'Google (Tag Manager and Analytics): website analytics, only with your consent.',
          'Google Workspace (Google Calendar and Meet): if connected, stores booked calls as calendar events and creates the meeting link.',
          'Resend: sends booking confirmation and reminder emails.',
          'Slack: our private workspace receives a notification for each new booking.',
          'Email: messages sent to us are handled by our own mail server.',
        ],
      },
      { p: 'We do not control these providers. Please read their policies for details on how they handle data.' },
    ],
  },
  {
    heading: 'How long we keep information',
    blocks: [
      {
        p: 'We keep emails and call notes only as long as needed to reply to you, prepare for calls and run any services you agree to, unless the law requires us to keep them longer.',
      },
    ],
  },
  {
    heading: 'Your choices',
    blocks: [
      {
        p: `You can ask us to see, correct or delete the personal information we hold about you by emailing ${SITE.email}. We will respond within a reasonable time.`,
      },
    ],
  },
  {
    heading: 'Children',
    blocks: [
      {
        p: 'Our services are for businesses and adults. We do not knowingly collect personal information from children under 13. If you believe a child has sent us information, email us and we will delete it.',
      },
    ],
  },
  {
    heading: 'Security',
    blocks: [
      {
        p: 'We use reasonable safeguards, including HTTPS and limited access to our inboxes and tools. No internet transmission or storage is completely secure, so we cannot guarantee absolute security.',
      },
    ],
  },
  {
    heading: 'Changes to this policy',
    blocks: [
      {
        p: 'We may update this policy from time to time. When we do, we will change the “last updated” date below.',
      },
    ],
  },
];

function slug(s: string) {
  return `legal-${s.toLowerCase().replace(/[^a-z0-9]+/g, '-')}`;
}

export default function PrivacyPage() {
  return (
    <PageShell>
      <Section narrow>
        <p className="eyebrow">Legal</p>
        <h1>Privacy Policy</h1>
        <p className="muted small">Last updated: {LAST_UPDATED}</p>

        {sections.map((s) => (
          <section key={s.heading} aria-labelledby={slug(s.heading)} style={{ marginTop: 32 }}>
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
      </Section>
    </PageShell>
  );
}
