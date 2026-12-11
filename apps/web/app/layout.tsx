import type { Metadata, Viewport } from 'next';
import { PUBLIC_APP_URL_DEFAULT } from '@/lib/public-app-url';
import { headers } from 'next/headers';
import { AccessibilityToolbarClient } from '@/lib/module-api/a11y/components-a11y-AccessibilityToolbarClient';
import { accessibilityBootstrapScript } from '@/lib/module-api/a11y/lib-a11y-apply-preferences';
import { DialogHost } from '@/components/shared/dialogs';
import { CookieNotice } from '@/lib/module-api/legal/components-legal-cookies-CookieNotice';
import { fontVariables } from './fonts';
import { moduleGate } from '@/lib/platform/authorize';
import './globals.css';

/** Same-origin metadata (manifest, OG URLs) — avoids manifest fetch getting HTML from the wrong host on Vercel. */
function metadataBaseUrl(): URL {
  const explicit = process.env.NEXT_PUBLIC_APP_URL?.trim();
  if (explicit) {
    try {
      return new URL(explicit.endsWith('/') ? explicit : `${explicit}/`);
    } catch {
      /* fall through */
    }
  }
  const vercel = process.env.VERCEL_URL?.trim();
  if (vercel) {
    const origin = vercel.startsWith('http') ? vercel : `https://${vercel}`;
    try {
      return new URL(origin.endsWith('/') ? origin : `${origin}/`);
    } catch {
      /* fall through */
    }
  }
  return new URL(`${PUBLIC_APP_URL_DEFAULT}/`);
}

export const metadata: Metadata = {
  title: {
    default: 'NuraWell | הדרך החכמה לחיים בריאים',
    template: '%s | NuraWell',
  },
  description:
    'NuraWell — מערכת פרימיום לשינוי אורח חיים. מסע מובנה, קורסים, מנטור AI אישי והרגלים יומיים. בלי דיאטה, בלי ספירת קלוריות, בלי הרעבה.',
  keywords: [
    'NuraWell',
    'אורח חיים בריא',
    'קורסים אונליין',
    'AI',
    'בריאות',
    'הרגלים',
    'מנטור אישי',
    'מסע אישי',
  ],
  authors: [{ name: 'NuraWell' }],
  creator: 'NuraWell',
  publisher: 'NuraWell',
  metadataBase: metadataBaseUrl(),
  alternates: {
    canonical: '/',
  },
  openGraph: {
    title: 'NuraWell | הדרך החכמה לחיים בריאים',
    description: 'מסע מובנה, קורסים ומנטור AI — ליווי אישי לשינוי אורח חיים בלי דיאטה',
    type: 'website',
    locale: 'he_IL',
    siteName: 'NuraWell',
    images: [{ url: '/og-image.png', width: 1200, height: 630, alt: 'NuraWell — הדרך החכמה לחיים בריאים' }],
  },
  twitter: {
    card: 'summary_large_image',
    title: 'NuraWell | הדרך החכמה לחיים בריאים',
    description: 'מסע מובנה, קורסים ומנטור AI — ליווי אישי לשינוי אורח חיים',
    images: ['/og-image.png'],
  },
  robots: {
    index: true,
    follow: true,
    googleBot: { index: true, follow: true, 'max-image-preview': 'large' },
  },
  icons: {
    icon: [
      { url: '/favicon.ico', sizes: '16x16 32x32 48x48' },
      { url: '/icon.svg', type: 'image/svg+xml' },
    ],
    apple: { url: '/apple-touch-icon.png', sizes: '180x180' },
  },
};

export const viewport: Viewport = {
  width: 'device-width',
  initialScale: 1,
  maximumScale: 5,
  userScalable: true,
  viewportFit: 'cover',
  themeColor: [
    { media: '(prefers-color-scheme: light)', color: '#14b8a6' },
    { media: '(prefers-color-scheme: dark)', color: '#0f766e' },
  ],
};

// skipcq: JS-0067
export default async function RootLayout({
  children,
}: Readonly<{
  children: React.ReactNode;
}>) {
  const nonce = (await headers()).get('x-nonce') ?? undefined;
  const siteOrigin = metadataBaseUrl().origin;
  // Console toggle drives the toolbar. moduleOn never throws and fails open on central outage.
  const a11yOn = await moduleGate.moduleOn('a11y').catch(() => true);
  return (
    <html lang="he" dir="rtl" translate="no" className={`notranslate ${fontVariables}`} suppressHydrationWarning>
      <head>
        <meta name="google" content="notranslate" />
        {a11yOn ? (
          <script
            nonce={nonce}
            // skipcq: JS-0440 -- static bootstrap script from our own code, CSP nonce
            dangerouslySetInnerHTML={{ __html: accessibilityBootstrapScript() }}
          />
        ) : null}
        <script
          nonce={nonce}
          type="application/ld+json"
          dangerouslySetInnerHTML={{
            __html: JSON.stringify({
              '@context': 'https://schema.org',
              '@type': 'WebSite',
              name: 'NuraWell',
              url: siteOrigin,
              description: 'מערכת פרימיום לשינוי אורח חיים עם מנטור AI',
              inLanguage: 'he',
            }),
          }}
        />
      </head>
      <body className="min-h-screen bg-background font-sans antialiased notranslate">
        <a
          href="#main-content"
          className="absolute inset-s-[-10000px] top-auto z-100 overflow-hidden focus:fixed focus:inset-s-4 focus:top-16 focus:h-auto focus:w-auto focus:overflow-visible focus:rounded-xl focus:bg-secondary-600 focus:px-4 focus:py-3 focus:text-on-dark focus:shadow-lg focus:outline-hidden focus:ring-2 focus:ring-secondary-300"
        >
          דלג לתוכן הראשי
        </a>
        <AccessibilityToolbarClient enabled={a11yOn}>{children}</AccessibilityToolbarClient>
        <DialogHost />
        <CookieNotice />
      </body>
    </html>
  );
}
