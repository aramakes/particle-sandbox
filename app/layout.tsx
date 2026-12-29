import type { Metadata, Viewport } from 'next';
import '@fontsource/inter/latin-400.css';
import '@fontsource/inter/latin-500.css';
import '@fontsource/inter/latin-600.css';
import '@fontsource/inter/latin-700.css';
import '@fontsource/jetbrains-mono/latin-400.css';
import '@fontsource/jetbrains-mono/latin-600.css';
import './globals.css';

const GAME_URL = 'https://aramakes.github.io/particle-sandbox/';
const HUB_URL = 'https://aramakes.github.io/ara-games/';
const OG_IMAGE = 'https://aramakes.github.io/ara-games/og-card.png';
const TITLE = 'Particle Sandbox — Free, Ad-Free Browser Falling Sand Game | ARA Games';
const DESCRIPTION =
  'Paint sand, water, fire, and walls in this free, ad-free 2D falling sand particle sandbox by ARA Games. No accounts, no downloads — runs in any browser.';

const JSON_LD = {
  '@context': 'https://schema.org',
  '@graph': [
    {
      '@type': 'VideoGame',
      name: 'Particle Sandbox',
      description: DESCRIPTION,
      url: GAME_URL,
      image: OG_IMAGE,
      genre: 'Sandbox',
      applicationCategory: 'Game',
      operatingSystem: 'Web Browser',
      playMode: 'SinglePlayer',
      isAccessibleForFree: true,
      offers: {
        '@type': 'Offer',
        price: '0',
        priceCurrency: 'USD',
      },
      isPartOf: {
        '@type': 'CollectionPage',
        name: 'ARA Games',
        url: HUB_URL,
      },
    },
    {
      '@type': 'VideoObject',
      name: 'Particle Sandbox — ARA Makes',
      description: 'Watch how Ara’s notebook idea became Particle Sandbox on ARA Makes.',
      thumbnailUrl: 'https://i.ytimg.com/vi/w5TX0Nu4XVQ/hqdefault.jpg',
      contentUrl: 'https://youtu.be/w5TX0Nu4XVQ',
      embedUrl: 'https://www.youtube.com/embed/w5TX0Nu4XVQ',
      isFamilyFriendly: true,
      publisher: {
        '@type': 'Organization',
        name: 'ARA Makes',
        url: 'https://www.youtube.com/@ARA_Makes',
      },
    },
    {
      '@type': 'BreadcrumbList',
      itemListElement: [
        {
          '@type': 'ListItem',
          position: 1,
          name: 'ARA Games',
          item: HUB_URL,
        },
        {
          '@type': 'ListItem',
          position: 2,
          name: 'Particle Sandbox',
          item: GAME_URL,
        },
      ],
    },
  ],
};

export const metadata: Metadata = {
  title: TITLE,
  description: DESCRIPTION,
  alternates: { canonical: GAME_URL },
  openGraph: {
    type: 'website',
    siteName: 'ARA Games',
    url: GAME_URL,
    title: TITLE,
    description: DESCRIPTION,
    images: [{ url: OG_IMAGE, width: 1200, height: 630, alt: 'ARA Games — Particle Sandbox' }],
  },
  twitter: {
    card: 'summary_large_image',
    title: TITLE,
    description: DESCRIPTION,
    images: [OG_IMAGE],
  },
};

export const viewport: Viewport = { themeColor: '#06080d' };

// Public (non-secret) Cloudflare Web Analytics site token; override or set to "" via NEXT_PUBLIC_CF_BEACON_TOKEN.
const DEFAULT_CF_BEACON_TOKEN = '504e2c02cff5484c8492e10f00df7e23';

export default function RootLayout({ children }: { children: React.ReactNode }) {
  const cfBeaconToken = (process.env.NEXT_PUBLIC_CF_BEACON_TOKEN ?? DEFAULT_CF_BEACON_TOKEN).trim();

  return (
    <html lang="en">
      <head>
        <script
          type="application/ld+json"
          dangerouslySetInnerHTML={{ __html: JSON.stringify(JSON_LD).replace(/</g, '\\u003c') }}
        />
        {cfBeaconToken ? (
          <script
            defer
            src="https://static.cloudflareinsights.com/beacon.min.js"
            data-cf-beacon={JSON.stringify({ token: cfBeaconToken })}
          />
        ) : null}
      </head>
      <body>{children}</body>
    </html>
  );
}
