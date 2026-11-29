/* Single source of truth for site-wide constants. Empty strings hide the matching links. */
export const SITE = {
  name: 'TrustedTechLeader',
  url: 'https://trustedtechleader.com',
  tagline: 'Content, ads, CRM and automation. Done for you.',
  email: 'abdul@trustedtechleader.com',
  phone: '', // No phone number yet. Phone links stay hidden while empty.
  phoneDisplay: '',
  instagram: '', // Footer hides social links while empty.
  linkedin: '',
  bookHref: 'https://calendly.com/meet_to_abdulrahman/ai-discovery-call',
  bookLabel: 'Book a free 20-min call',
  defaultTitle: 'Social Content, Ads, CRM & Automation | TrustedTechLeader',
  defaultDescription:
    'Founder-led marketing fulfillment for US small businesses: social posts and short videos, Meta and Google ads, CRM setup and automations. Free 20-minute consultation.',
} as const;

export const OG_IMAGE = '/assets/img/og-default.png';
