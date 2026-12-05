import type { Metadata, Viewport } from 'next';
import type { ReactNode } from 'react';
import { DM_Sans, JetBrains_Mono, Sora } from 'next/font/google';
import { SITE } from '@/lib/site';
import Tracking from '@/components/Tracking';
import AttributionTracker from '@/components/AttributionTracker';
import ChatWidget from '@/components/chat/ChatWidget';
import '@/styles/tokens.css';
import '@/styles/global.css';
import '@/styles/chrome.css';

const sora = Sora({ subsets: ['latin'], weight: ['600', '700'], variable: '--font-sora', display: 'swap' });
const dmSans = DM_Sans({ subsets: ['latin'], variable: '--font-dm-sans', display: 'swap' });
const mono = JetBrains_Mono({ subsets: ['latin'], variable: '--font-jetbrains', display: 'swap' });

export const metadata: Metadata = {
  metadataBase: new URL(SITE.url),
  title: { default: SITE.defaultTitle, template: '%s | TrustedTechLeader' },
  description: SITE.defaultDescription,
  openGraph: {
    type: 'website',
    siteName: SITE.name,
    locale: 'en_US',
    title: SITE.defaultTitle,
    description: SITE.defaultDescription,
    images: [{ url: '/assets/img/og-default.png', width: 1200, height: 630 }],
  },
  twitter: { card: 'summary_large_image', images: ['/assets/img/og-default.png'] },
  icons: {
    icon: [
      { url: '/favicon.ico', sizes: '48x48' },
      { url: '/favicon.svg', type: 'image/svg+xml' },
    ],
    apple: '/apple-touch-icon.png',
  },
};

export const viewport: Viewport = { themeColor: '#F5F3EE' };

export default function RootLayout({ children }: { children: ReactNode }) {
  return (
    <html lang="en" data-scroll-behavior="smooth" className={`${sora.variable} ${dmSans.variable} ${mono.variable}`}>
      <body>
        {children}
        <Tracking />
        <AttributionTracker />
        <ChatWidget />
      </body>
    </html>
  );
}
