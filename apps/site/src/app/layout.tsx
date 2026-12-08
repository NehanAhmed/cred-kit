import type { Metadata, Viewport } from 'next';
import type { ReactNode } from 'react';

import { GeistSans } from 'geist/font/sans';
import { GeistMono } from 'geist/font/mono';
import localFont from 'next/font/local';
import Script from 'next/script';

import { MotionProvider } from '@/components/motion/motion-provider';
import { site } from '@/content/site';
import { siteUrl } from '@/lib/site-url';

import './globals.css';

const wordmark = localFont({
  src: '../fonts/InstrumentSerif-Regular.ttf',
  variable: '--font-instrument-serif',
  display: 'swap',
  weight: '400',
  style: 'normal'
});

export const metadata: Metadata = {
  metadataBase: new URL(siteUrl),
  title: site.title,
  description: site.description,
  applicationName: site.name,
  alternates: {
    canonical: '/'
  },
  openGraph: {
    type: 'website',
    locale: 'en_US',
    url: '/',
    siteName: site.name,
    title: site.title,
    description: site.description
  },
  twitter: {
    card: 'summary_large_image',
    title: site.title,
    description: site.description
  }
};

export const viewport: Viewport = {
  themeColor: '#000000',
  colorScheme: 'dark'
};

const motionScript = `try{if(!window.matchMedia('(prefers-reduced-motion: reduce)').matches){document.documentElement.classList.add('motion-ok')}}catch(e){}`;

const analyticsProvider = process.env.NEXT_PUBLIC_ANALYTICS;
const plausibleDomain = process.env.NEXT_PUBLIC_PLAUSIBLE_DOMAIN;
const gaMeasurementId = process.env.NEXT_PUBLIC_GA_MEASUREMENT_ID?.trim();
const gaEnabled =
  analyticsProvider === 'google' &&
  typeof gaMeasurementId === 'string' &&
  /^G-[A-Z0-9]+$/.test(gaMeasurementId);

const gaInitScript = gaEnabled
  ? `window.dataLayer=window.dataLayer||[];function gtag(){dataLayer.push(arguments);}gtag('js',new Date());gtag('config','${gaMeasurementId}');`
  : '';

export default function RootLayout({ children }: Readonly<{ children: ReactNode }>) {
  return (
    <html
      lang="en"
      className={`dark ${GeistSans.variable} ${GeistMono.variable} ${wordmark.variable}`}
      suppressHydrationWarning
    >
      <head>
        <script dangerouslySetInnerHTML={{ __html: motionScript }} />
        {gaEnabled ? (
          <>
            <script async src={`https://www.googletagmanager.com/gtag/js?id=${gaMeasurementId}`} />
            <script dangerouslySetInnerHTML={{ __html: gaInitScript }} />
          </>
        ) : null}
      </head>
      <body className="min-h-svh">
        {analyticsProvider === 'plausible' && plausibleDomain ? (
          <Script
            defer
            data-domain={plausibleDomain}
            src="https://plausible.io/js/script.js"
            strategy="afterInteractive"
          />
        ) : null}
        <a
          href="#main"
          className="sr-only focus:not-sr-only focus:fixed focus:top-4 focus:left-4 focus:z-50 focus:rounded-md focus:bg-primary focus:px-4 focus:py-2 focus:text-sm focus:font-medium focus:text-primary-foreground focus:ring-2 focus:ring-ring focus:ring-offset-2 focus:ring-offset-background"
        >
          Skip to content
        </a>
        {children}
        <MotionProvider />
      </body>
    </html>
  );
}
